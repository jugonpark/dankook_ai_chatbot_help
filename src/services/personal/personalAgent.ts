import type { AgentInteractiveCard, ToolExecutionRecord } from '../../types/agent';
import type {
  PendingCourseMutation,
  PersonalCourseRecord,
} from '../../types/personal';
import type { AudienceScope, StructuredAnswer } from '../../types/regulation';
import {
  computePersonalAcademicSummary,
  filterTimetableByActiveTerm,
} from './academicMetrics';
import { parseNaturalLanguageCourseCommand } from './nlCourseParser';
import { extractEntities } from '../conversation/entityExtractor';
import { parseNaturalLanguageScheduleCommand } from './nlScheduleParser';
import { normalizeCourseKey, PersonalAcademicRepository } from './personalDb';
import { buildGroundedExamStudyPlan, computeDeterministicRetakeStrategy } from './retakeStrategy';
import {
  buildAcademicAdminPlan,
  OFFICIAL_GENERAL_SEMESTER_CREDIT_LIMIT,
  runAcademicHealthCheck,
  simulateAcademicStrategies,
} from './decisionEngine';
import { evaluateAllVerifiedNotices, buildNoticeEvidence, getNoticeWindowStatus } from './noticeEngine';

const CONFIRM_RE = /^(?:확인|저장|저장해|저장해줘|등록해|등록해줘|응|네|예|오케이|ok)[!?.~\s]*$/i;
const CANCEL_RE = /^(?:취소|취소해|취소해줘|안\s*할래|그만|아니|아니요)[!?.~\s]*$/;
const KO_DAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

export class PersonalAgentController {
  private repo: PersonalAcademicRepository;
  private pendingMutations = new Map<string, PendingCourseMutation>();
  private committedMutationIds = new Set<string>();
  private mutationSeq = 0;

  private nextMutationId(prefix: string): string {
    this.mutationSeq += 1;
    return `${prefix}-${Date.now()}-${this.mutationSeq}`;
  }

  constructor(repo: PersonalAcademicRepository) {
    this.repo = repo;
  }

  public getPendingMutation(conversationId: string): PendingCourseMutation | undefined {
    return this.pendingMutations.get(conversationId);
  }

  public clearSession(conversationId: string): void {
    this.pendingMutations.delete(conversationId);
  }

  public clearAll(): void {
    this.pendingMutations.clear();
    this.committedMutationIds.clear();
  }

  private buildPersonalAnswer(params: {
    query: string;
    scope: AudienceScope;
    goalLabel: string;
    coreAnswer: string;
    card?: AgentInteractiveCard;
    steps: ToolExecutionRecord[];
    pendingMutation?: PendingCourseMutation;
    suggestedQuestions?: string[];
    answerSources?: import('../../types/conversation').AnswerSource[];
  }): StructuredAnswer {
    return {
      query: params.query,
      scope: params.scope,
      mode: 'lexical-only',
      confidence: 'high',
      latencyMs: Math.max(1, params.steps.reduce((s, r) => s + r.latencyMs, 0)),
      isGrounded: true,
      coreAnswer: params.coreAnswer,
      audienceLabel: 'MY 단잇 개인 학사 기록',
      needsScopeClarification: false,
      conditions: [],
      exceptions: [],
      primaryArticle: null,
      secondaryArticles: [],
      relatedArticles: [],
      tables: [],
      revisionDate: null,
      effectiveDate: null,
      additionalNotes: [
        '사용자가 직접 입력해 브라우저 로컬(IndexedDB)에 저장한 자체 관리 성적이며, 단국대 공식 포털 성적과는 별도입니다.',
      ],
      suggestedQuestions: params.suggestedQuestions ?? [
        '내 누적 평점 알려줘',
        '내 전공 평점 알려줘',
        '내 재수강 후보 분석해줘',
      ],
      officialSourceUrl: params.answerSources?.[0]?.url ?? 'https://portal.dankook.ac.kr/',
      answerSources: params.answerSources,
      hits: [],
      agentMeta: {
        usedAgent: true,
        goal: params.pendingMutation ? 'personal_grade_manage' : 'personal_grade_query',
        goalLabel: params.goalLabel,
        plannerSource: 'rule_planner',
        executionStatus: 'completed',
        executedSteps: params.steps,
        interactiveCard: params.card,
        validationPassed: true,
        fallbackTriggered: false,
        totalLatencyMs: Math.max(1, params.steps.reduce((s, r) => s + r.latencyMs, 0)),
      },
      pendingPersonalMutation: params.pendingMutation,
    };
  }

  /**
   * Explicitly commits a previously previewed mutation to IndexedDB ONLY after user confirmation.
   */
  public async confirmPendingMutation(
    conversationId: string,
    scope: AudienceScope = 'undergraduate',
    expectedMutationId?: string
  ): Promise<StructuredAnswer | null> {
    const pending = this.pendingMutations.get(conversationId);
    if (!pending) return null;
    if (expectedMutationId && pending.mutationId !== expectedMutationId) {
      return null;
    }
    if (this.committedMutationIds.has(pending.mutationId)) return null;
    // Remove and mark committed synchronously before any await to prevent duplicate execution
    this.pendingMutations.delete(conversationId);
    this.committedMutationIds.add(pending.mutationId);

    const t0 = performance.now();

    try {
      return await this.executeConfirmedMutation(pending, scope, t0);
    } catch (err) {
      // Storage failure -> rollback committed flag and rethrow so caller NEVER shows success
      this.committedMutationIds.delete(pending.mutationId);
      throw err;
    }
  }

  private async executeConfirmedMutation(
    pending: PendingCourseMutation,
    scope: AudienceScope,
    t0: number
  ): Promise<StructuredAnswer | null> {
    // Schedule (Timetable / Task) mutation commit
    if (pending.scheduleMutation) {
      const sm = pending.scheduleMutation;
      if (sm.domain === 'timetable' && sm.action === 'update' && sm.targetId && sm.timetablePatch) {
        const { updated } = await this.repo.updateTimetableEntry(sm.targetId, sm.timetablePatch);
        const latencyMs = Math.max(1, Math.round(performance.now() - t0));
        return this.buildPersonalAnswer({
          query: '시간표 수정 확인',
          scope,
          goalLabel: '개인 시간표 수정 완료',
          coreAnswer: updated
            ? `'${updated.courseName}' 시간표를 ${updated.dayOfWeek}요일 ${updated.startTime}~${updated.endTime}${updated.room ? ` (${updated.room})` : ''}로 수정했어요.`
            : '수정할 시간표 항목을 찾지 못했어요.',
          steps: [
            {
              stepId: 'personal-tt-upd',
              toolId: 'updateCourseRecord',
              label: '시간표 수정 저장',
              status: updated ? 'completed' : 'failed',
              input: { id: sm.targetId, patch: sm.timetablePatch },
              evidenceIds: [],
              latencyMs,
            },
          ],
          suggestedQuestions: ['내 시간표 보여줘'],
        });
      }
      if (sm.domain === 'task' && sm.action === 'update' && sm.targetId && sm.taskPatch) {
        const { updated } = await this.repo.updateTask(sm.targetId, sm.taskPatch);
        const latencyMs = Math.max(1, Math.round(performance.now() - t0));
        return this.buildPersonalAnswer({
          query: '일정 수정 확인',
          scope,
          goalLabel: '개인 일정 수정 완료',
          coreAnswer: updated
            ? `'${updated.title}' 일정을 [${updated.dueDate}]로 수정 저장했어요.`
            : '수정할 일정을 찾지 못했어요.',
          steps: [
            {
              stepId: 'personal-task-upd',
              toolId: 'updateCourseRecord',
              label: '개인 일정 수정 저장',
              status: updated ? 'completed' : 'failed',
              input: { id: sm.targetId, patch: sm.taskPatch },
              evidenceIds: [],
              latencyMs,
            },
          ],
          suggestedQuestions: ['내 과제 목록 알려줘'],
        });
      }
      if (sm.domain === 'timetable' && sm.action === 'add' && sm.timetableEntry) {
        const { added: entry } = await this.repo.addTimetableEntry(sm.timetableEntry);
        const latencyMs = Math.max(1, Math.round(performance.now() - t0));
        return this.buildPersonalAnswer({
          query: '시간표 저장 확인',
          scope,
          goalLabel: '개인 시간표 등록 완료',
          coreAnswer: `${entry.dayOfWeek}요일 ${entry.startTime}~${entry.endTime} '${entry.courseName}'${entry.room ? ` (${entry.room})` : ''} 수업을 로컬 시간표에 저장했어요.`,
          steps: [
            {
              stepId: 'personal-tt-add',
              toolId: 'addCourseRecords',
              label: '시간표 로컬 저장',
              status: 'completed',
              input: { courseName: entry.courseName, dayOfWeek: entry.dayOfWeek },
              evidenceIds: [],
              latencyMs,
            },
          ],
          suggestedQuestions: ['오늘 시간표 알려줘', '다음 수업 뭐야?'],
        });
      }
      if (sm.domain === 'timetable' && sm.action === 'delete' && sm.targetId) {
        await this.repo.deleteTimetableEntry(sm.targetId);
        const latencyMs = Math.max(1, Math.round(performance.now() - t0));
        return this.buildPersonalAnswer({
          query: '시간표 삭제 확인',
          scope,
          goalLabel: '개인 시간표 삭제 완료',
          coreAnswer: `'${sm.targetLabel ?? '선택한 수업'}'을 로컬 시간표에서 삭제했어요.`,
          steps: [
            {
              stepId: 'personal-tt-del',
              toolId: 'deleteCourseRecord',
              label: '시간표 항목 삭제',
              status: 'completed',
              input: { id: sm.targetId },
              evidenceIds: [],
              latencyMs,
            },
          ],
          suggestedQuestions: ['내 시간표 보여줘'],
        });
      }
      if (sm.domain === 'task' && sm.action === 'add' && sm.taskItem) {
        const { added: task } = await this.repo.addTask(sm.taskItem);
        const latencyMs = Math.max(1, Math.round(performance.now() - t0));
        return this.buildPersonalAnswer({
          query: '일정 저장 확인',
          scope,
          goalLabel: '개인 과제/시험 일정 등록 완료',
          coreAnswer: `[${task.dueDate}] '${task.title}' 일정을 MY 단잇 개인 일정에 저장했어요.`,
          steps: [
            {
              stepId: 'personal-task-add',
              toolId: 'addCourseRecords',
              label: '개인 일정 로컬 저장',
              status: 'completed',
              input: { title: task.title, dueDate: task.dueDate },
              evidenceIds: [],
              latencyMs,
            },
          ],
          suggestedQuestions: ['내 과제 목록 알려줘', '시험 공부 계획 세워줘'],
        });
      }
      if (sm.domain === 'task' && sm.action === 'complete' && sm.targetId) {
        await this.repo.toggleTask(sm.targetId);
        const latencyMs = Math.max(1, Math.round(performance.now() - t0));
        return this.buildPersonalAnswer({
          query: '일정 완료 확인',
          scope,
          goalLabel: '개인 일정 완료 처리',
          coreAnswer: `'${sm.targetLabel ?? '선택한 일정'}'을 완료 상태로 변경했어요.`,
          steps: [
            {
              stepId: 'personal-task-complete',
              toolId: 'updateCourseRecord',
              label: '개인 일정 완료 체크',
              status: 'completed',
              input: { id: sm.targetId },
              evidenceIds: [],
              latencyMs,
            },
          ],
          suggestedQuestions: ['미완료 과제 알려줘'],
        });
      }
      if (sm.domain === 'task' && sm.action === 'delete' && sm.targetId) {
        await this.repo.deleteTask(sm.targetId);
        const latencyMs = Math.max(1, Math.round(performance.now() - t0));
        return this.buildPersonalAnswer({
          query: '일정 삭제 확인',
          scope,
          goalLabel: '개인 일정 삭제 완료',
          coreAnswer: `'${sm.targetLabel ?? '선택한 일정'}'을 MY 단잇 개인 일정에서 삭제했어요.`,
          steps: [
            {
              stepId: 'personal-task-del',
              toolId: 'deleteCourseRecord',
              label: '개인 일정 삭제',
              status: 'completed',
              input: { id: sm.targetId },
              evidenceIds: [],
              latencyMs,
            },
          ],
          suggestedQuestions: ['내 과제 목록 알려줘'],
        });
      }
    }
    if (pending.action === 'add') {
      const { added, skippedDuplicates, snapshot } = await this.repo.addCourses(pending.courses, {
        skipDuplicates: true,
      });
      const summary = computePersonalAcademicSummary(snapshot.courses, snapshot.profile);
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      const dupMsg =
        skippedDuplicates.length > 0
          ? ` (중복 ${skippedDuplicates.length}건 제외)`
          : '';
      return this.buildPersonalAnswer({
        query: '성적 저장 확인',
        scope,
        goalLabel: '개인 과목 성적 저장 완료',
        coreAnswer: `로컬 데이터베이스에 ${added.length}개 과목을 저장했어요${dupMsg}. 현재 확정 누적 평점은 ${summary.cumulativeGpa !== null ? summary.cumulativeGpa.toFixed(2) : '산정 불가'} (취득 ${summary.earnedCredits}학점)입니다.`,
        steps: [
          {
            stepId: 'personal-add',
            toolId: 'addCourseRecords',
            label: `과목 ${added.length}건 로컬 저장`,
            status: 'completed',
            input: { count: pending.courses.length },
            output: { addedCount: added.length, skippedDuplicates: skippedDuplicates.length },
            evidenceIds: [],
            latencyMs,
          },
        ],
      });
    }

    if (pending.action === 'update' && pending.targetCourseId && pending.updatePatch) {
      const { updated } = await this.repo.updateCourse(pending.targetCourseId, pending.updatePatch);
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      return this.buildPersonalAnswer({
        query: '성적 수정 확인',
        scope,
        goalLabel: '개인 과목 성적 수정 완료',
        coreAnswer: updated
          ? `'${updated.courseName}' 과목을 ${updated.grade} (${updated.gradeStatus}) 상태로 수정 저장했어요.`
          : '수정할 과목을 찾지 못해 변경이 적용되지 않았어요.',
        steps: [
          {
            stepId: 'personal-update',
            toolId: 'updateCourseRecord',
            label: '과목 성적 수정 저장',
            status: updated ? 'completed' : 'failed',
            input: { courseId: pending.targetCourseId, patch: pending.updatePatch },
            evidenceIds: [],
            latencyMs,
          },
        ],
      });
    }

    if (pending.action === 'delete' && pending.targetCourseId) {
      const { deleted } = await this.repo.deleteCourse(pending.targetCourseId);
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      return this.buildPersonalAnswer({
        query: '성적 삭제 확인',
        scope,
        goalLabel: '개인 과목 성적 삭제 완료',
        coreAnswer: deleted
          ? '선택한 과목 기록을 로컬 데이터베이스에서 삭제했어요.'
          : '삭제할 과목을 찾지 못했어요.',
        steps: [
          {
            stepId: 'personal-delete',
            toolId: 'deleteCourseRecord',
            label: '과목 기록 삭제',
            status: deleted ? 'completed' : 'failed',
            input: { courseId: pending.targetCourseId },
            evidenceIds: [],
            latencyMs,
          },
        ],
      });
    }

    return null;
  }

  public cancelPendingMutation(
    conversationId: string,
    scope: AudienceScope = 'undergraduate',
    expectedMutationId?: string
  ): StructuredAnswer | null {
    const pending = this.pendingMutations.get(conversationId);
    if (!pending) return null;
    if (expectedMutationId && pending.mutationId !== expectedMutationId) {
      return null;
    }
    this.pendingMutations.delete(conversationId);
    return this.buildPersonalAnswer({
      query: '변경 취소',
      scope,
      goalLabel: '변경 요청 취소',
      coreAnswer: '요청하신 변경을 취소했어요. 로컬 데이터베이스는 변경되지 않았습니다.',
      steps: [],
    });
  }

  /**
   * Handles personal grade mutations (preview-first!) and personal grade read queries.
   * Returns `null` for non-personal queries so standard regulation search & Agent proceed untouched.
   */
  public async tryHandlePersonalTurn(params: {
    conversationId: string;
    query: string;
    scope: AudienceScope;
    now?: Date;
  }): Promise<StructuredAnswer | null> {
    const { conversationId, query, scope } = params;
    const now = params.now ?? new Date();
    const trimmed = query.trim();

    // 1. Handle text confirmation or cancellation for an active pending mutation
    if (this.pendingMutations.has(conversationId)) {
      if (CONFIRM_RE.test(trimmed)) {
        return this.confirmPendingMutation(conversationId, scope);
      }
      if (CANCEL_RE.test(trimmed)) {
        return this.cancelPendingMutation(conversationId, scope);
      }
      // User moved to a different question -> discard stale pending mutation so it NEVER auto-executes
      this.pendingMutations.delete(conversationId);
    }

    // 2. Check natural-language course mutation (add / update / delete) -> PREVIEW ONLY, NO DB WRITE YET!
    const parsed = parseNaturalLanguageCourseCommand(trimmed);
    if (parsed.intent !== 'none') {
      const snap = await this.repo.loadSnapshot();

      if (parsed.intent === 'add') {
        if (parsed.missingSemester) {
          return this.buildPersonalAnswer({
            query: trimmed,
            scope,
            goalLabel: '성적 등록 — 학기 정보 확인',
            coreAnswer:
              '연도와 학기 정보를 함께 알려주셔야 정확히 등록할 수 있어요. 예: "2026년 1학기 전자회로 3학점 A+ 등록해 줘"',
            steps: [],
            suggestedQuestions: ['2026년 1학기 전자회로 3학점 A+ 등록해 줘'],
          });
        }

        if (parsed.errors.length > 0 && parsed.courses.length === 0) {
          return this.buildPersonalAnswer({
            query: trimmed,
            scope,
            goalLabel: '성적 입력값 검증 오류',
            coreAnswer: `입력값을 확인해 주세요: ${parsed.errors.join(' ')}`,
            steps: [],
          });
        }

        const existingKeys = new Set(
          snap.courses.map((c) => normalizeCourseKey(c.academicYear, c.semester, c.courseName))
        );
        const duplicates = parsed.courses
          .filter((c) => existingKeys.has(normalizeCourseKey(c.academicYear, c.semester, c.courseName)))
          .map((c) => ({
            courseName: c.courseName,
            academicYear: c.academicYear,
            semester: c.semester,
          }));

        const pending: PendingCourseMutation = {
          mutationId: this.nextMutationId('mut'),
          action: 'add',
          summary: `${parsed.academicYear}년 ${parsed.semester} 과목 ${parsed.courses.length}건 등록 예정`,
          courses: parsed.courses,
          duplicates,
          warnings: [
            ...parsed.errors,
            ...(duplicates.length > 0
              ? [`이미 같은 학기에 등록된 과목(${duplicates.map((d) => d.courseName).join(', ')})은 저장 시 중복 제외됩니다.`]
              : []),
          ],
          createdAt: Date.now(),
        };
        this.pendingMutations.set(conversationId, pending);

        return this.buildPersonalAnswer({
          query: trimmed,
          scope,
          goalLabel: '성적 등록 미리보기 (저장 전 확인)',
          coreAnswer: `${pending.summary}이에요. 아직 데이터베이스에 저장되지 않았습니다. 아래 내역을 확인한 뒤 [저장 확인]을 누르거나 "확인"이라고 입력해 주세요.`,
          steps: [],
          pendingMutation: pending,
          suggestedQuestions: ['확인', '취소'],
        });
      }

      if (parsed.intent === 'update' && parsed.targetCourseName) {
        const matched = snap.courses.find(
          (c) =>
            c.courseName.toLowerCase().includes(parsed.targetCourseName!.toLowerCase()) &&
            (!parsed.academicYear || c.academicYear === parsed.academicYear) &&
            (!parsed.semester || c.semester === parsed.semester)
        );
        if (!matched) {
          return this.buildPersonalAnswer({
            query: trimmed,
            scope,
            goalLabel: '과목 조회 결과 없음',
            coreAnswer: `'${parsed.targetCourseName}' 과목을 MY 단잇 성적 기록에서 찾지 못했어요.`,
            steps: [],
          });
        }
        const pending: PendingCourseMutation = {
          mutationId: this.nextMutationId('mut'),
          action: 'update',
          summary: `'${matched.courseName}' (${matched.academicYear}년 ${matched.semester}) 수정 예정`,
          courses: [],
          targetCourseId: matched.id,
          updatePatch: {
            ...(parsed.updatedGrade ? { grade: parsed.updatedGrade } : {}),
            ...(parsed.updatedStatus ? { gradeStatus: parsed.updatedStatus } : {}),
          },
          duplicates: [],
          warnings: [],
          createdAt: Date.now(),
        };
        this.pendingMutations.set(conversationId, pending);
        return this.buildPersonalAnswer({
          query: trimmed,
          scope,
          goalLabel: '성적 수정 미리보기 (저장 전 확인)',
          coreAnswer: `${pending.summary}이에요. 아직 저장되지 않았습니다. 적용하시려면 [저장 확인]을 눌러 주세요.`,
          steps: [],
          pendingMutation: pending,
          suggestedQuestions: ['확인', '취소'],
        });
      }

      if (parsed.intent === 'delete' && parsed.targetCourseName) {
        const matched = snap.courses.find(
          (c) =>
            c.courseName.toLowerCase().includes(parsed.targetCourseName!.toLowerCase()) &&
            (!parsed.academicYear || c.academicYear === parsed.academicYear) &&
            (!parsed.semester || c.semester === parsed.semester)
        );
        if (!matched) {
          return this.buildPersonalAnswer({
            query: trimmed,
            scope,
            goalLabel: '과목 조회 결과 없음',
            coreAnswer: `'${parsed.targetCourseName}' 과목을 MY 단잇 성적 기록에서 찾지 못했어요.`,
            steps: [],
          });
        }
        const pending: PendingCourseMutation = {
          mutationId: this.nextMutationId('mut'),
          action: 'delete',
          summary: `'${matched.courseName}' (${matched.academicYear}년 ${matched.semester}, ${matched.grade}) 삭제 예정`,
          courses: [],
          targetCourseId: matched.id,
          duplicates: [],
          warnings: [],
          createdAt: Date.now(),
        };
        this.pendingMutations.set(conversationId, pending);
        return this.buildPersonalAnswer({
          query: trimmed,
          scope,
          goalLabel: '성적 삭제 미리보기 (삭제 전 확인)',
          coreAnswer: `${pending.summary}이에요. 아직 삭제되지 않았습니다. 삭제하시려면 [삭제 확인]을 눌러 주세요.`,
          steps: [],
          pendingMutation: pending,
          suggestedQuestions: ['확인', '취소'],
        });
      }
    }

    // 2.5 Check natural-language timetable & task/exam commands (reads + preview-before-write mutations)
    const sched = parseNaturalLanguageScheduleCommand(trimmed, now);
    if (sched.domain !== 'none') {
      if (sched.error) {
        return this.buildPersonalAnswer({
          query: trimmed,
          scope,
          goalLabel: '입력값 검증 오류',
          coreAnswer: sched.error,
          steps: [],
        });
      }

      const tSched = performance.now();
      const snap = await this.repo.loadSnapshot();
      const latencyMs = Math.max(1, Math.round(performance.now() - tSched));
      const activeTermTimetable = filterTimetableByActiveTerm(snap.timetable, snap.profile);

      if (sched.domain === 'timetable') {
        if (sched.action === 'read_today') {
          const todayKo = KO_DAYS[now.getDay()];
          const todays = activeTermTimetable
            .filter((e) => e.dayOfWeek === todayKo)
            .sort((a, b) => a.startTime.localeCompare(b.startTime));
          const termLabel =
            snap.profile.activeAcademicYear && snap.profile.activeSemester
              ? ` (${snap.profile.activeAcademicYear}년 ${snap.profile.activeSemester} 기준)`
              : '';
          return this.buildPersonalAnswer({
            query: trimmed,
            scope,
            goalLabel: `오늘(${todayKo}요일) 시간표 조회`,
            coreAnswer:
              todays.length > 0
                ? `오늘(${todayKo}요일)${termLabel} 등록된 수업은 총 ${todays.length}개예요: ${todays.map((e) => `${e.startTime}~${e.endTime} ${e.courseName}${e.room ? `(${e.room})` : ''}`).join(', ')}.`
                : `오늘(${todayKo}요일)${termLabel} MY 단잇에 등록된 수업이 없어요.`,
            steps: [
              {
                stepId: 'read-tt-today',
                toolId: 'getSemesterGrades',
                label: '오늘 시간표 조회',
                status: 'completed',
                input: { dayOfWeek: todayKo },
                evidenceIds: [],
                latencyMs,
              },
            ],
            suggestedQuestions: ['다음 수업 뭐야?', '내 시간표 보여줘'],
          });
        }

        if (sched.action === 'read_next') {
          const todayKo = KO_DAYS[now.getDay()];
          const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
          const upcoming = activeTermTimetable
            .filter((e) => e.dayOfWeek === todayKo && e.startTime > hhmm)
            .sort((a, b) => a.startTime.localeCompare(b.startTime));
          const next = upcoming[0];
          return this.buildPersonalAnswer({
            query: trimmed,
            scope,
            goalLabel: '다음 수업 안내',
            coreAnswer: next
              ? `오늘(${todayKo}요일) 다음 수업은 ${next.startTime}~${next.endTime} '${next.courseName}'${next.room ? ` (${next.room})` : ''}입니다.`
              : `오늘(${todayKo}요일) 현재 시각(${hhmm}) 이후 예정된 등록 수업이 없어요.`,
            steps: [
              {
                stepId: 'read-tt-next',
                toolId: 'getSemesterGrades',
                label: '다음 수업 조회',
                status: 'completed',
                input: { dayOfWeek: todayKo, currentTime: hhmm },
                evidenceIds: [],
                latencyMs,
              },
            ],
            suggestedQuestions: ['오늘 시간표 알려줘', '내 과제 목록 알려줘'],
          });
        }

        if (sched.action === 'read_all') {
          return this.buildPersonalAnswer({
            query: trimmed,
            scope,
            goalLabel: '내 시간표 전체 조회',
            coreAnswer:
              activeTermTimetable.length > 0
                ? `등록된 수업은 총 ${activeTermTimetable.length}개예요: ${activeTermTimetable.map((e) => `${e.academicYear}-${e.semester} ${e.dayOfWeek} ${e.startTime}~${e.endTime} ${e.courseName}${e.room ? `(${e.room})` : ''}`).join(' / ')}.`
                : '아직 MY 단잇에 등록된 시간표가 없어요. 예: "월요일 09:00~10:30 전자회로 공학관 301호 시간표 등록해줘"',
            steps: [
              {
                stepId: 'read-tt-all',
                toolId: 'getSemesterGrades',
                label: '전체 시간표 조회',
                status: 'completed',
                input: {},
                evidenceIds: [],
                latencyMs,
              },
            ],
          });
        }

        if (sched.action === 'add') {
          if (sched.missingExplicitTime) {
            return this.buildPersonalAnswer({
              query: trimmed,
              scope,
              goalLabel: '시간표 등록 — 정확한 시각 확인',
              coreAnswer:
                '단잇은 교시 번호(예: 1교시)를 임의 시각으로 추정하지 않아요. 정확한 시작~종료 시각(HH:MM~HH:MM)을 함께 알려주세요. 예: "월요일 09:00~10:30 전자회로 공학관 301호 시간표 등록해줘"',
              steps: [],
              suggestedQuestions: ['월요일 09:00~10:30 전자회로 공학관 301호 시간표 등록해줘'],
            });
          }
          if (sched.missingDayOfWeek) {
            return this.buildPersonalAnswer({
              query: trimmed,
              scope,
              goalLabel: '시간표 등록 — 요일 확인',
              coreAnswer:
                '수업 요일(월~토)이 누락되어 임의로 요일을 지정하지 않았어요. 요일을 함께 알려주세요. 예: "수요일 09:00~10:30 전자회로 시간표 등록해줘"',
              steps: [],
            });
          }
          if (!sched.courseName || !sched.dayOfWeek || !sched.startTime || !sched.endTime) {
            return this.buildPersonalAnswer({
              query: trimmed,
              scope,
              goalLabel: '시간표 입력 정보 부족',
              coreAnswer:
                '요일, 시각(HH:MM~HH:MM), 과목명을 함께 알려주세요. 예: "수요일 13:00~14:30 운영체제 시간표 추가해줘"',
              steps: [],
            });
          }
          const entry = {
            academicYear:
              sched.academicYear ?? snap.profile.activeAcademicYear ?? now.getFullYear(),
            semester:
              sched.semester ??
              snap.profile.activeSemester ??
              (now.getMonth() + 1 <= 7 ? '1학기' : '2학기'),
            courseName: sched.courseName,
            dayOfWeek: sched.dayOfWeek,
            startTime: sched.startTime,
            endTime: sched.endTime,
            room: sched.room,
          };
          const pending: PendingCourseMutation = {
            mutationId: this.nextMutationId('mut-tt'),
            action: 'add',
            summary: `${entry.academicYear}년 ${entry.semester} ${entry.dayOfWeek}요일 ${entry.startTime}~${entry.endTime} '${entry.courseName}'${entry.room ? ` (${entry.room})` : ''} 시간표 등록 예정`,
            courses: [],
            scheduleMutation: {
              domain: 'timetable',
              action: 'add',
              timetableEntry: entry,
            },
            duplicates: [],
            warnings: [],
            createdAt: Date.now(),
          };
          this.pendingMutations.set(conversationId, pending);
          return this.buildPersonalAnswer({
            query: trimmed,
            scope,
            goalLabel: '시간표 등록 미리보기 (저장 전 확인)',
            coreAnswer: `${pending.summary}이에요. 아직 저장되지 않았습니다. 아래 내역을 확인한 뒤 [로컬 저장 확인]을 눌러 주세요.`,
            steps: [],
            pendingMutation: pending,
            suggestedQuestions: ['확인', '취소'],
          });
        }

        if (sched.action === 'update' && sched.courseName) {
          const matches = snap.timetable.filter(
            (e) =>
              e.courseName.toLowerCase().includes(sched.courseName!.toLowerCase()) &&
              (!sched.academicYear || e.academicYear === sched.academicYear) &&
              (!sched.semester || e.semester === sched.semester)
          );
          if (matches.length === 0) {
            return this.buildPersonalAnswer({
              query: trimmed,
              scope,
              goalLabel: '시간표 조회 결과 없음',
              coreAnswer: `'${sched.courseName}' 수업을 MY 단잇 시간표에서 찾지 못했어요.`,
              steps: [],
            });
          }
          if (matches.length > 1) {
            const listStr = matches
              .map((m) => `${m.academicYear}-${m.semester} ${m.dayOfWeek} ${m.startTime}~${m.endTime} ${m.courseName}`)
              .join(', ');
            return this.buildPersonalAnswer({
              query: trimmed,
              scope,
              goalLabel: '수정 대상 선택 필요',
              coreAnswer: `'${sched.courseName}' 수업이 ${matches.length}건 등록되어 있어요 (${listStr}). 연도·학기 또는 요일을 함께 지정해 주세요.`,
              steps: [],
            });
          }
          const matched = matches[0];
          const patch = {
            ...(sched.dayOfWeek ? { dayOfWeek: sched.dayOfWeek } : {}),
            ...(sched.startTime && sched.endTime
              ? { startTime: sched.startTime, endTime: sched.endTime }
              : {}),
            ...(sched.room ? { room: sched.room } : {}),
          };
          if (Object.keys(patch).length === 0) {
            return this.buildPersonalAnswer({
              query: trimmed,
              scope,
              goalLabel: '수정할 항목 누락',
              coreAnswer: '변경할 요일, 시각(HH:MM~HH:MM), 또는 강의실을 함께 입력해 주세요.',
              steps: [],
            });
          }
          const pending: PendingCourseMutation = {
            mutationId: this.nextMutationId('mut-tt-upd'),
            action: 'update',
            summary: `'${matched.courseName}' (${matched.dayOfWeek} ${matched.startTime}~${matched.endTime}) 시간표 수정 예정`,
            courses: [],
            scheduleMutation: {
              domain: 'timetable',
              action: 'update',
              targetId: matched.id,
              targetLabel: matched.courseName,
              timetablePatch: patch,
            },
            duplicates: [],
            warnings: [],
            createdAt: Date.now(),
          };
          this.pendingMutations.set(conversationId, pending);
          return this.buildPersonalAnswer({
            query: trimmed,
            scope,
            goalLabel: '시간표 수정 미리보기 (저장 전 확인)',
            coreAnswer: `${pending.summary}이에요. 적용하시려면 [로컬 저장 확인]을 눌러 주세요.`,
            steps: [],
            pendingMutation: pending,
            suggestedQuestions: ['확인', '취소'],
          });
        }

        if (sched.action === 'delete' && sched.courseName) {
          const matches = snap.timetable.filter(
            (e) =>
              e.courseName.toLowerCase().includes(sched.courseName!.toLowerCase()) &&
              (!sched.dayOfWeek || e.dayOfWeek === sched.dayOfWeek) &&
              (!sched.academicYear || e.academicYear === sched.academicYear) &&
              (!sched.semester || e.semester === sched.semester)
          );
          if (matches.length === 0) {
            return this.buildPersonalAnswer({
              query: trimmed,
              scope,
              goalLabel: '시간표 조회 결과 없음',
              coreAnswer: `'${sched.courseName}' 수업을 MY 단잇 시간표에서 찾지 못했어요.`,
              steps: [],
            });
          }
          if (matches.length > 1) {
            const listStr = matches
              .map((m) => `${m.academicYear}-${m.semester} ${m.dayOfWeek}요일 ${m.startTime}~${m.endTime} ${m.courseName}`)
              .join(', ');
            return this.buildPersonalAnswer({
              query: trimmed,
              scope,
              goalLabel: '삭제 대상 선택 필요',
              coreAnswer: `'${sched.courseName}' 수업이 ${matches.length}건 있어요 (${listStr}). 오삭제를 막기 위해 요일이나 학기를 함께 지정해 주세요. 예: "수요일 ${sched.courseName} 시간표 삭제해줘"`,
              steps: [],
            });
          }
          const matched = matches[0];
          const label = `${matched.dayOfWeek} ${matched.startTime}~${matched.endTime} ${matched.courseName}`;
          const pending: PendingCourseMutation = {
            mutationId: this.nextMutationId('mut-tt-del'),
            action: 'delete',
            summary: `'${label}' 시간표 삭제 예정`,
            courses: [],
            scheduleMutation: {
              domain: 'timetable',
              action: 'delete',
              targetId: matched.id,
              targetLabel: label,
            },
            duplicates: [],
            warnings: [],
            createdAt: Date.now(),
          };
          this.pendingMutations.set(conversationId, pending);
          return this.buildPersonalAnswer({
            query: trimmed,
            scope,
            goalLabel: '시간표 삭제 미리보기 (삭제 전 확인)',
            coreAnswer: `${pending.summary}이에요. 삭제하시려면 [삭제 확인]을 눌러 주세요.`,
            steps: [],
            pendingMutation: pending,
            suggestedQuestions: ['확인', '취소'],
          });
        }
      }

      if (sched.domain === 'task') {
        if (sched.action === 'read_all') {
          const open = snap.tasks
            .filter((t) => !t.completed)
            .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
          return this.buildPersonalAnswer({
            query: trimmed,
            scope,
            goalLabel: '내 과제·시험 일정 조회',
            coreAnswer:
              open.length > 0
                ? `미완료 개인 일정은 총 ${open.length}건이에요: ${open.map((t) => `[${t.dueDate}] ${t.title}`).join(', ')}.`
                : '현재 미완료 개인 과제·시험 일정이 없어요.',
            steps: [
              {
                stepId: 'read-tasks-all',
                toolId: 'getSemesterGrades',
                label: '개인 과제/시험 조회',
                status: 'completed',
                input: {},
                evidenceIds: [],
                latencyMs,
              },
            ],
            suggestedQuestions: ['시험 공부 계획 세워줘'],
          });
        }

        if (sched.action === 'add') {
          if (!sched.dueDate) {
            return this.buildPersonalAnswer({
              query: trimmed,
              scope,
              goalLabel: '일정 등록 — 마감일 확인',
              coreAnswer:
                '마감일(예: 2026-04-20, 4월 20일, 내일)을 함께 알려주셔야 정확히 등록할 수 있어요.',
              steps: [],
              suggestedQuestions: ['내일까지 운영체제 과제 등록해줘'],
            });
          }
          const taskItem = {
            title: sched.title ?? '개인 일정',
            kind: sched.kind ?? 'personal',
            dueDate: sched.dueDate,
            priority: sched.priority ?? 'medium',
            completed: false,
          };
          const warnings: string[] = [];
          if (sched.relativeDateUsed) {
            warnings.push(
              `상대 날짜("${sched.relativeDateUsed}")를 기기 현재 날짜 기준으로 ${sched.dueDate}로 계산했습니다. 날짜가 맞는지 확인해 주세요.`
            );
          }
          const pending: PendingCourseMutation = {
            mutationId: this.nextMutationId('mut-task'),
            action: 'add',
            summary: `[${taskItem.dueDate}] '${taskItem.title}' 개인 일정 등록 예정`,
            courses: [],
            scheduleMutation: {
              domain: 'task',
              action: 'add',
              taskItem,
            },
            duplicates: [],
            warnings,
            createdAt: Date.now(),
          };
          this.pendingMutations.set(conversationId, pending);
          return this.buildPersonalAnswer({
            query: trimmed,
            scope,
            goalLabel: '개인 일정 등록 미리보기 (저장 전 확인)',
            coreAnswer: `${pending.summary}이에요. 아직 저장되지 않았습니다. 확인 후 [로컬 저장 확인]을 눌러 주세요.`,
            steps: [],
            pendingMutation: pending,
            suggestedQuestions: ['확인', '취소'],
          });
        }

        if (sched.action === 'update' && sched.title) {
          const targetNorm = sched.title.toLowerCase().replace(/\s*(?:과제|시험|일정)$/g, '').trim();
          const matches = snap.tasks.filter((t) => {
            const titleNorm = t.title.toLowerCase();
            return (
              titleNorm.includes(sched.title!.toLowerCase()) ||
              (targetNorm.length > 0 && (titleNorm.includes(targetNorm) || targetNorm.includes(titleNorm)))
            );
          });
          if (matches.length === 0) {
            return this.buildPersonalAnswer({
              query: trimmed,
              scope,
              goalLabel: '개인 일정 조회 결과 없음',
              coreAnswer: `'${sched.title}' 일정을 MY 단잇 목록에서 찾지 못했어요.`,
              steps: [],
            });
          }
          if (matches.length > 1) {
            const listStr = matches.map((m) => `[${m.dueDate}] ${m.title}`).join(', ');
            return this.buildPersonalAnswer({
              query: trimmed,
              scope,
              goalLabel: '수정 대상 선택 필요',
              coreAnswer: `일치하는 일정이 ${matches.length}건 있어요 (${listStr}). 정확한 제목을 지정해 주세요.`,
              steps: [],
            });
          }
          if (!sched.dueDate) {
            return this.buildPersonalAnswer({
              query: trimmed,
              scope,
              goalLabel: '수정할 마감일 누락',
              coreAnswer: '변경할 새 마감일(예: 2026-04-25)을 함께 알려주세요.',
              steps: [],
            });
          }
          const matched = matches[0];
          const pending: PendingCourseMutation = {
            mutationId: this.nextMutationId('mut-task-upd'),
            action: 'update',
            summary: `'${matched.title}' 마감일을 ${matched.dueDate} → ${sched.dueDate}로 수정 예정`,
            courses: [],
            scheduleMutation: {
              domain: 'task',
              action: 'update',
              targetId: matched.id,
              targetLabel: matched.title,
              taskPatch: { dueDate: sched.dueDate },
            },
            duplicates: [],
            warnings: sched.relativeDateUsed
              ? [`상대 날짜("${sched.relativeDateUsed}")를 ${sched.dueDate}로 계산했습니다.`]
              : [],
            createdAt: Date.now(),
          };
          this.pendingMutations.set(conversationId, pending);
          return this.buildPersonalAnswer({
            query: trimmed,
            scope,
            goalLabel: '일정 수정 미리보기 (저장 전 확인)',
            coreAnswer: `${pending.summary}이에요. 적용하시려면 [로컬 저장 확인]을 눌러 주세요.`,
            steps: [],
            pendingMutation: pending,
            suggestedQuestions: ['확인', '취소'],
          });
        }

        if ((sched.action === 'complete' || sched.action === 'delete') && sched.title) {
          const targetNorm = sched.title.toLowerCase().replace(/\s*(?:과제|시험|일정)$/g, '').trim();
          const matches = snap.tasks.filter((t) => {
            const titleNorm = t.title.toLowerCase();
            const titleMatch =
              titleNorm.includes(sched.title!.toLowerCase()) ||
              (targetNorm.length > 0 && (titleNorm.includes(targetNorm) || targetNorm.includes(titleNorm)));
            return titleMatch && (!sched.dueDate || t.dueDate === sched.dueDate);
          });
          if (matches.length === 0) {
            return this.buildPersonalAnswer({
              query: trimmed,
              scope,
              goalLabel: '개인 일정 조회 결과 없음',
              coreAnswer: `'${sched.title}' 일정을 MY 단잇 목록에서 찾지 못했어요.`,
              steps: [],
            });
          }
          if (matches.length > 1) {
            const listStr = matches.map((m) => `[${m.dueDate}] ${m.title}`).join(', ');
            return this.buildPersonalAnswer({
              query: trimmed,
              scope,
              goalLabel: '대상 일정 선택 필요',
              coreAnswer: `일치하는 일정이 ${matches.length}건 있어요 (${listStr}). 날짜나 정확한 제목을 함께 지정해 주세요.`,
              steps: [],
            });
          }
          const matched = matches[0];
          const pending: PendingCourseMutation = {
            mutationId: this.nextMutationId(`mut-task-${sched.action}`),
            action: sched.action,
            summary:
              sched.action === 'complete'
                ? `[${matched.dueDate}] '${matched.title}' 완료 처리 예정`
                : `[${matched.dueDate}] '${matched.title}' 삭제 예정`,
            courses: [],
            scheduleMutation: {
              domain: 'task',
              action: sched.action,
              targetId: matched.id,
              targetLabel: matched.title,
            },
            duplicates: [],
            warnings: [],
            createdAt: Date.now(),
          };
          this.pendingMutations.set(conversationId, pending);
          return this.buildPersonalAnswer({
            query: trimmed,
            scope,
            goalLabel:
              sched.action === 'complete'
                ? '일정 완료 처리 확인'
                : '일정 삭제 미리보기 (삭제 전 확인)',
            coreAnswer: `${pending.summary}이에요. 적용하시려면 확인 버튼을 눌러 주세요.`,
            steps: [],
            pendingMutation: pending,
            suggestedQuestions: ['확인', '취소'],
          });
        }
      }
    }

    // 2.54 DAN:IT Notice-to-Action MVP (2 verified EEE notices + English exemption credit impact)
    if (/공학\s*인증\s*포기|영어\s*교과\s*면제|내게\s*해당하는\s*공지|학과\s*공지\s*(?:확인|판정|보여)/.test(trimmed)) {
      if (scope === 'graduate' || extractEntities(trimmed).studentType === 'graduate') return null;
      const tNotice = performance.now();
      const snap = await this.repo.loadSnapshot();
      const evaluated = evaluateAllVerifiedNotices(snap.profile, snap.noticeStates ?? {}, now);
      const isEnglishQuery = /영어\s*교과\s*면제/.test(trimmed);
      const filtered = /공학\s*인증/.test(trimmed)
        ? evaluated.filter((e) => e.notice.id === 'notice-eee-abeek-waiver')
        : isEnglishQuery
          ? evaluated.filter((e) => e.notice.id === 'notice-eee-english-exemption')
          : evaluated;
      const latencyMs = Math.max(1, Math.round(performance.now() - tNotice));
      const lead = filtered[0];
      const noticeViews = new Map(filtered.map(ev => [ev.notice.id,
        getNoticeWindowStatus(ev.notice, now.getTime()) === 'open' ? null : buildNoticeEvidence(ev.notice, false, now.getTime())]));
      const leadPolicy = lead ? noticeViews.get(lead.notice.id) : null;

      // Personal credit-impact analysis for English exemption using academicMetrics.ts
      let englishImpactItem: { id: string; category: 'academic'; title: string; detail: string } | null = null;
      let englishLeadSuffix = '';
      if (isEnglishQuery) {
        const sum = computePersonalAcademicSummary(snap.courses, snap.profile);
        const targetCr = sum.graduationProgress.targetCredits;
        const remainCr = sum.graduationProgress.remainingCredits;
        if (snap.courses.length === 0 || targetCr === null) {
          englishImpactItem = {
            id: 'notice-eng-impact',
            category: 'academic',
            title: '영어교과 면제 학점 영향 분석 (데이터 부족으로 잔여학점 미확정)',
            detail: `현재 MY 단잇 등록 취득학점은 ${sum.earnedCredits}학점(일반 P 과목 ${sum.passCredits}학점 포함), 졸업 목표학점은 ${targetCr !== null ? `${targetCr}학점` : '미설정'}입니다. 성적 기록이 불완전하거나 졸업 목표학점이 미설정되어 정확한 부족학점을 확정하지 않았습니다. 단, 영어교과 면제 Pass는 일반 P 과목과 달리 취득학점이 0학점이므로 부족한 졸업학점은 다른 교과로 대체 이수해야 하며, 기존 F 성적이 있더라도 삭제되지 않습니다.`,
          };
          englishLeadSuffix =
            ' (참고: 영어교과 면제 Pass는 취득학점이 부여되지 않으며, 현재 성적/졸업목표 미완비로 잔여학점은 확정하지 않았습니다.)';
        } else {
          englishImpactItem = {
            id: 'notice-eng-impact',
            category: 'academic',
            title: `영어교과 면제 전후 학점 비교 (취득 ${sum.earnedCredits} → ${sum.earnedCredits}학점 · 잔여 ${remainCr} → ${remainCr}학점)`,
            detail: `사용자 설정 졸업 목표(${targetCr}학점) 대비 현재 취득학점은 ${sum.earnedCredits}학점(일반 P 과목 ${sum.passCredits}학점 포함)입니다. 영어교과 면제는 일반 P 과목과 달리 학점이 부여되지 않는 Pass 처리이므로 면제 후에도 취득학점은 ${sum.earnedCredits}학점, 잔여학점은 ${remainCr}학점으로 동일합니다. 부족한 ${remainCr}학점은 다른 교과로 이수해야 하며, 기존 F 성적이 있는 경우에도 기존 F는 그대로 유지됩니다.`,
          };
          englishLeadSuffix = ` 현재 등록 성적 기준 면제 전후 취득학점은 ${sum.earnedCredits}학점(변동 없음), 목표(${targetCr}학점) 대비 잔여학점은 ${remainCr}학점으로 동일합니다.`;
        }
      }

      return this.buildPersonalAnswer({
        query: trimmed,
        scope,
        goalLabel: 'Notice-to-Action (검수된 전자전기공학과 공지 판정)',
        answerSources: filtered.map(e => ({kind:'notice',id:e.notice.id,label:`${e.notice.department} ${e.notice.title}`,url:e.notice.sourceUrl})),
        coreAnswer: lead
          ? leadPolicy
            ? `${leadPolicy.text}${englishLeadSuffix}`
            : `[${lead.status}] ${lead.notice.shortTitle}: ${lead.headline}. 지금 할 행동: ${lead.nextAction}${englishLeadSuffix}`
          : '현재 검수된 전자전기공학과 공지 2건을 기준으로 확인해 드립니다.',
        card: {
          kind: 'action_plan',
          title: '내게 해당하는 공식 학과 공지 (전자전기공학과 검수 2건 MVP)',
          headline: `검수 기준일 2026-12-05 (Asia/Seoul) · 학교 전체 공지 자동 수집이 아닌 직접 검수 공지 기반`,
          actionItems: [
            ...filtered.map((ev) => ({
              id: `notice-${ev.notice.id}`,
              category: 'academic' as const,
              title: noticeViews.get(ev.notice.id)
                ? `${ev.notice.shortTitle} — ${getNoticeWindowStatus(ev.notice, now.getTime()) === 'expired' ? '마감된 과거 공지' : '신청 시작 전 공지'}`
                : `[${ev.status}] ${ev.notice.shortTitle} (${ev.dDayLabel} · 마감 ${ev.notice.deadlineIso})`,
              detail: noticeViews.get(ev.notice.id)?.text ?? `${ev.nextAction} | 근거: ${ev.reason} | 제출/신청: ${ev.notice.submissionPath}`,
            })),
            ...(englishImpactItem ? [englishImpactItem] : []),
          ],
          assumptions: [
            '사용자가 입력하지 않은 캠퍼스·학과·학번·편입/전과·졸업예정·영어이수 정보는 임의로 가정하지 않습니다.',
            '영어교과 면제 승인 시 Pass(P)로만 인정되며 일반 취득학점은 부여되지 않습니다(기존 F 성적 유지).',
          ],
        },
        steps: [
          {
            stepId: 'notice-to-action',
            toolId: 'getGraduationProgress',
            label: isEnglishQuery ? '영어교과 면제 판정 및 학점 영향 분석' : '검수 공지 개인화 판정',
            status: 'completed',
            input: { noticeCount: filtered.length },
            evidenceIds: [],
            latencyMs,
          },
        ],
        suggestedQuestions: filtered
          .filter((e) => e.canRegisterDeadline)
          .map((e) => `${e.notice.deadlineIso} ${e.notice.shortTitle} 마감 개인 일정 등록해줘`),
      });
    }

    // 2.55 DAN:IT Decision Engine — 1) 나의 학사 건강진단
    if (/(?:학사\s*건강\s*진단|학사\s*진단|내\s*학사\s*상태\s*(?:진단|점검))/.test(trimmed)) {
      const tDiag = performance.now();
      const snap = await this.repo.loadSnapshot();
      const report = runAcademicHealthCheck({
        courses: snap.courses,
        profile: snap.profile,
        tasks: snap.tasks,
        now,
      });
      const latencyMs = Math.max(1, Math.round(performance.now() - tDiag));
      return this.buildPersonalAnswer({
        query: trimmed,
        scope,
        goalLabel: 'DAN:IT 나의 학사 건강진단',
        coreAnswer: `총 7개 학사 항목을 진단했어요: 충족 ${report.counts['충족']}건 · 미충족 ${report.counts['미충족']}건 · 확인 필요 ${report.counts['확인 필요']}건 · 해당 없음 ${report.counts['해당 없음']}건입니다. 아래 항목별 근거와 조치를 확인해 보세요.`,
        card: {
          kind: 'action_plan',
          title: '나의 학사 건강진단 결과 (7개 항목)',
          headline: `충족 ${report.counts['충족']} · 미충족 ${report.counts['미충족']} · 확인 필요 ${report.counts['확인 필요']} · 해당 없음 ${report.counts['해당 없음']}`,
          actionItems: report.items.map((it) => ({
            id: `hc-${it.id}`,
            category: 'academic',
            title: `[${it.status}] ${it.title} — ${it.summary}`,
            detail: it.detail,
          })),
          assumptions: [report.caveat],
        },
        steps: [
          {
            stepId: 'decision-health-check',
            toolId: 'getGraduationProgress',
            label: '학사 건강진단 7항목 분석',
            status: 'completed',
            input: { courseCount: snap.courses.length, taskCount: snap.tasks.length },
            evidenceIds: ['DKU-2-1-1-ARTICLE-47', 'DKU-2-1-2-ARTICLE-7', 'DKU-2-1-2-ARTICLE-7-3'],
            latencyMs,
          },
        ],
        suggestedQuestions: ['AI 학업 전략 비교해줘', '내 재수강 전략 추천해줘'],
      });
    }

    // 2.56 DAN:IT Decision Engine — 2) AI 학업 전략 시뮬레이터
    if (
      /(?:학업\s*전략|수강\s*전략|전략\s*비교|학점\s*전략\s*(?:비교|시뮬|추천))/.test(trimmed) &&
      !/재수강\s*전략/.test(trimmed)
    ) {
      const tStrat = performance.now();
      const snap = await this.repo.loadSnapshot();
      const maxCrMatch = trimmed.match(/(\d{2})\s*학점/);
      const targetMatch = trimmed.match(/목표\s*(?:평점\s*)?(\d\.\d{1,2})/);
      const stratReport = simulateAcademicStrategies({
        courses: snap.courses,
        profile: snap.profile,
        maxSemesterCredits: maxCrMatch ? Number(maxCrMatch[1]) : OFFICIAL_GENERAL_SEMESTER_CREDIT_LIMIT,
        customTargetGpa: targetMatch ? Number(targetMatch[1]) : undefined,
      });
      const latencyMs = Math.max(1, Math.round(performance.now() - tStrat));
      const top = stratReport.strategies[0];
      return this.buildPersonalAnswer({
        query: trimmed,
        scope,
        goalLabel: 'DAN:IT AI 학업 전략 시뮬레이터',
        coreAnswer: `사용자 설정 수강학점 상한 ${stratReport.userMaxSemesterCredits}학점(학칙 시행세칙 제4조 일반 19학점 기준과 구분)으로 ${stratReport.strategies.length}가지 전략을 비교했어요. 평점 최대화 전략 기준 예상 평점은 ${top.projectedGpa !== null ? top.projectedGpa.toFixed(2) : '산정 불가'}(취득 +${top.earnedCreditsGain}학점)입니다.`,
        card: {
          kind: 'action_plan',
          title: `AI 학업 전략 비교 (상한 ${stratReport.userMaxSemesterCredits}학점 · 원시 평점합계 기준)`,
          headline: `현재 평점 ${stratReport.baseGpa !== null ? stratReport.baseGpa.toFixed(2) : '미산정'} · 취득 ${stratReport.baseEarnedCredits}학점`,
          actionItems: stratReport.strategies.map((s) => ({
            id: `strat-${s.id}`,
            category: 'academic',
            title: `${s.title} — 예상 평점 ${s.projectedGpa !== null ? s.projectedGpa.toFixed(2) : '-'}${s.deltaGpa !== null ? ` (${s.deltaGpa >= 0 ? '+' : ''}${s.deltaGpa.toFixed(2)})` : ''} · 취득 +${s.earnedCreditsGain}학점`,
            detail: `${s.tagline} | 장점: ${s.pros[0]} | 유의: ${s.cons[0]}`,
          })),
          assumptions: stratReport.officialCaveats,
        },
        steps: [
          {
            stepId: 'decision-strategy-sim',
            toolId: 'analyzeRetakeCandidates',
            label: '0/1 Knapsack DP 학업 전략 비교',
            status: 'completed',
            input: { maxSemesterCredits: stratReport.userMaxSemesterCredits },
            evidenceIds: ['DKU-2-1-2-ARTICLE-7', 'DKU-2-1-1-ARTICLE-47'],
            latencyMs,
          },
        ],
        suggestedQuestions: ['내 학사 건강진단 해줘', '졸업유예 고민 해결 플랜 짜줘'],
      });
    }

    // 2.57 DAN:IT Decision Engine — 3) AI 학사행정 해결 플랜
    const adminPlan = buildAcademicAdminPlan({
      query: trimmed,
      courses: (await this.repo.loadSnapshot()).courses,
      profile: (await this.repo.loadSnapshot()).profile,
    });
    if (adminPlan) {
      return this.buildPersonalAnswer({
        query: trimmed,
        scope,
        goalLabel: adminPlan.title,
        coreAnswer: `${adminPlan.conclusion} (${adminPlan.situationAnalysis})`,
        card: {
          kind: 'action_plan',
          title: adminPlan.title,
          headline: `담당 부서: ${adminPlan.departmentContact}`,
          actionItems: [
            {
              id: 'ap-cond',
              category: 'academic',
              title: '1. 공식 학칙 적용 조건',
              detail: adminPlan.applicableConditions.join(' / '),
            },
            ...adminPlan.optionComparison.map((opt, idx) => ({
              id: `ap-opt-${idx}`,
              category: 'academic' as const,
              title: `2-${idx + 1}. 선택지 비교 — ${opt.option}`,
              detail: `장점: ${opt.benefit} | 유의: ${opt.risk}`,
            })),
            {
              id: 'ap-docs',
              category: 'academic',
              title: '3. 준비 서류 및 확인 사항',
              detail: adminPlan.requiredDocuments.join(', '),
            },
            {
              id: 'ap-sched',
              category: 'academic',
              title: '4. 일정 등록 제안 (자동 저장 없음)',
              detail: adminPlan.suggestedSchedulePrompt,
            },
          ],
          assumptions: [
            '사용자 확인 없이 개인 데이터를 변경하지 않습니다. 일정 등록을 원하시면 위 예시처럼 마감일을 입력해 주세요.',
          ],
        },
        steps: [
          {
            stepId: 'decision-admin-plan',
            toolId: 'getGraduationProgress',
            label: '학사행정 해결 플랜 생성',
            status: 'completed',
            input: { topic: adminPlan.topic },
            evidenceIds: adminPlan.regulationIds,
            latencyMs: 1,
          },
        ],
        suggestedQuestions: ['내 학사 건강진단 해줘', 'AI 학업 전략 비교해줘'],
      });
    }

    // 2.6 P1 Deterministic Retake Strategy Optimizer (works with or without "내")
    if (/(?:재수강\s*(?:전략|조합|최적화|추천)|재수강.*학점포기.*비교|학점포기.*재수강.*비교)/.test(trimmed)) {
      const tOpt = performance.now();
      const snap = await this.repo.loadSnapshot();
      const report = computeDeterministicRetakeStrategy(snap.courses, snap.profile);
      const latencyMs = Math.max(1, Math.round(performance.now() - tOpt));

      if (!report.hasEnoughData || !report.bestSemesterCombination) {
        return this.buildPersonalAnswer({
          query: trimmed,
          scope,
          goalLabel: 'AI 재수강 전략 분석',
          coreAnswer:
            snap.courses.length === 0
              ? 'MY 단잇에 등록된 확정 성적이 아직 없어 재수강 전략을 계산할 수 없어요. 먼저 성적을 등록해 주세요.'
              : '현재 확정 성적 중 학칙 시행세칙 제7조(C+ 이하) 재수강 대상 과목이 없어 추가 재수강 조합이 필요하지 않아요.',
          steps: [
            {
              stepId: 'retake-opt',
              toolId: 'analyzeRetakeCandidates',
              label: '재수강 최적 조합 계산',
              status: 'completed',
              input: {},
              evidenceIds: ['DKU-2-1-2-ARTICLE-7'],
              latencyMs,
            },
          ],
        });
      }

      const best = report.bestSemesterCombination;
      const names = best.selectedCourses
        .map((c) => `${c.courseName}(${c.grade}, ${c.credits}학점)`)
        .join(', ');
      const waiverGpaText =
        best.waiverComparison.waiverAfterGpa !== null
          ? `${best.waiverComparison.waiverAfterGpa.toFixed(2)} (${(best.waiverComparison.waiverDeltaGpa ?? 0) >= 0 ? '+' : ''}${(best.waiverComparison.waiverDeltaGpa ?? 0).toFixed(2)})`
          : '산정 불가(남은 평점학점 0)';
      return this.buildPersonalAnswer({
        query: trimmed,
        scope,
        goalLabel: '결정론적 재수강 전략 및 학점포기 비교',
        coreAnswer: `한 학기 최대 6학점 제한 내 최적 재수강 조합은 ${names} (총 ${best.totalCredits}학점)입니다. 모두 A(4.0) 취득 시 예상 평점은 ${best.beforeGpa.toFixed(2)} → ${best.afterGpa.toFixed(2)} (+${best.deltaGpa.toFixed(2)})이며, 동일 과목을 학점포기할 경우 평점은 ${waiverGpaText}이지만 취득학점이 ${best.waiverComparison.waiverEarnedCreditsDelta}학점 감소합니다.`,
        card: {
          kind: 'gpa_analysis',
          title: '재수강 최적 조합 vs 학점포기 비교 (결정론적 계산)',
          headline: `추천 조합(${best.totalCredits}학점) 재수강 시 ${best.beforeGpa.toFixed(2)} → ${best.afterGpa.toFixed(2)} (+${best.deltaGpa.toFixed(2)})`,
          metrics: [
            { label: '현재 확정 평점', value: `${best.beforeGpa.toFixed(2)}` },
            {
              label: '최적 재수강 예상 평점 (A 상한)',
              value: `${best.afterGpa.toFixed(2)} (+${best.deltaGpa.toFixed(2)})`,
              highlight: true,
            },
            {
              label: '동일 과목 학점포기 시 평점',
              value: waiverGpaText,
            },
            {
              label: '학점포기 시 취득학점 변화',
              value: `${best.waiverComparison.waiverEarnedCreditsDelta}학점`,
            },
          ],
          assumptions: [...report.assumptions, ...report.officialCaveats],
        },
        steps: [
          {
            stepId: 'retake-opt',
            toolId: 'analyzeRetakeCandidates',
            label: '재수강 6학점 조합 최적화',
            status: 'completed',
            input: { candidateCount: report.individualImpacts.length },
            output: {
              selectedCount: best.selectedCourses.length,
              totalCredits: best.totalCredits,
              deltaGpa: best.deltaGpa,
            },
            evidenceIds: ['DKU-2-1-2-ARTICLE-7', 'DKU-2-1-2-ARTICLE-7-3'],
            latencyMs,
          },
        ],
        suggestedQuestions: ['내 누적 평점 알려줘', '학점포기 조건이 뭐야?'],
      });
    }

    // 2.7 P1 Grounded Exam Study Planner (never fabricates unknown syllabus topics)
    if (/(?:시험\s*(?:공부|학습)\s*계획|공부\s*계획\s*(?:세워|짜|추천|만들)|중간고사\s*공부\s*계획|기말고사\s*공부\s*계획)/.test(trimmed)) {
      const tStudy = performance.now();
      const snap = await this.repo.loadSnapshot();
      const hoursMatch = trimmed.match(/(\d+(?:\.\d+)?)\s*시간/);
      const scopeMatch = trimmed.match(/범위[:\s]+([^,.\n]+)/);
      const plan = buildGroundedExamStudyPlan({
        tasks: snap.tasks,
        dailyHours: hoursMatch ? Number(hoursMatch[1]) : undefined,
        userProvidedScope: scopeMatch ? scopeMatch[1].trim() : undefined,
        now,
      });
      const latencyMs = Math.max(1, Math.round(performance.now() - tStudy));

      return this.buildPersonalAnswer({
        query: trimmed,
        scope,
        goalLabel: '시험 공부 계획 수립',
        coreAnswer: plan.summary,
        card:
          plan.items.length > 0
            ? {
                kind: 'action_plan',
                title: 'MY 단잇 시험·과제 학습 계획',
                headline: `마감일 기준 ${plan.items.length}개 일정 체크리스트`,
                actionItems: plan.items,
                assumptions: plan.missingScopeNotice
                  ? [
                      '세부 시험 범위가 입력되지 않아 단원·챕터명을 임의로 생성하지 않았습니다.',
                      '실제 출제 범위는 강의계획서 또는 담당 교수님 공지를 확인해 주세요.',
                    ]
                  : ['사용자가 입력한 시험 범위와 등록된 마감일을 기준으로 구성했습니다.'],
              }
            : undefined,
        steps: [
          {
            stepId: 'study-plan',
            toolId: 'getSemesterGrades',
            label: '등록된 시험·과제 기반 계획 생성',
            status: 'completed',
            input: { taskCount: snap.tasks.length },
            evidenceIds: [],
            latencyMs,
          },
        ],
        suggestedQuestions: ['내 과제 목록 알려줘', '오늘 시간표 알려줘'],
      });
    }

    // 3. Personal Read-Only Queries (require explicit first-person "내 / 나의 / MY 단잇 / 등록한")
    if (!/(?:^|\s)(?:내|나의|제|MY\s*단잇|등록한)\s*/i.test(trimmed)) {
      return null;
    }

    const t0 = performance.now();
    const snap = await this.repo.loadSnapshot();
    const summary = computePersonalAcademicSummary(snap.courses, snap.profile);
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));

    // 3a. Cumulative GPA
    if (/누적\s*평점|전체\s*평점|평균\s*평점|평점\s*(?:얼마|알려|보여)/.test(trimmed) && !/전공\s*평점/.test(trimmed)) {
      if (snap.courses.length === 0) {
        return this.buildPersonalAnswer({
          query: trimmed,
          scope,
          goalLabel: '누적 평점 조회',
          coreAnswer:
            '아직 MY 단잇에 등록된 성적이 없어요. 예: "2026년 1학기 전자회로 3학점 A+ 등록해 줘"처럼 말씀하시면 바로 계산해 드릴게요.',
          steps: [
            {
              stepId: 'read-cum-gpa',
              toolId: 'getCumulativeGPA',
              label: '개인 누적 평점 조회',
              status: 'completed',
              input: {},
              evidenceIds: [],
              latencyMs,
            },
          ],
        });
      }
      return this.buildPersonalAnswer({
        query: trimmed,
        scope,
        goalLabel: '내 누적 평점 분석',
        coreAnswer: `확정 성적 기준 누적 평점은 ${summary.cumulativeGpa !== null ? summary.cumulativeGpa.toFixed(2) : '산정 불가(평점반영 과목 없음)'}이며, 평점 산정 학점은 ${summary.gpaCredits}학점, 총 취득학점은 ${summary.earnedCredits}학점(P 과목 ${summary.passCredits}학점 포함)입니다.`,
        card: {
          kind: 'gpa_analysis',
          title: 'MY 단잇 누적 평점 현황',
          headline:
            summary.cumulativeGpa !== null
              ? `확정 누적 평점 ${summary.cumulativeGpa.toFixed(2)} / 4.50`
              : '평점 산정 대상 과목 없음',
          metrics: [
            {
              label: '확정 누적 평점',
              value: summary.cumulativeGpa !== null ? `${summary.cumulativeGpa.toFixed(2)}` : '산정 불가',
              highlight: true,
            },
            {
              label: '전공 평점',
              value: summary.majorGpa !== null ? `${summary.majorGpa.toFixed(2)}` : '산정 불가',
            },
            { label: '평점 산정 학점', value: `${summary.gpaCredits}학점` },
            { label: '총 취득학점 (P 포함)', value: `${summary.earnedCredits}학점` },
          ],
          assumptions: [
            '사용자 입력 자체 관리 성적 기준이며, 단국대 공식 포털 성적표와 다를 수 있습니다.',
            ...(summary.expectedCourseCount > 0 && summary.cumulativeGpaWithExpected !== null
              ? [
                  `예상 성적(${summary.expectedCourseCount}과목) 포함 시뮬레이션 평점은 ${summary.cumulativeGpaWithExpected.toFixed(2)}입니다(확정 성적과 분리 집계).`,
                ]
              : []),
          ],
        },
        steps: [
          {
            stepId: 'read-cum-gpa',
            toolId: 'getCumulativeGPA',
            label: '개인 누적 평점 조회',
            status: 'completed',
            input: {},
            evidenceIds: [],
            latencyMs,
          },
        ],
      });
    }

    // 3b. Major GPA
    if (/전공\s*평점/.test(trimmed)) {
      return this.buildPersonalAnswer({
        query: trimmed,
        scope,
        goalLabel: '내 전공 평점 조회',
        coreAnswer:
          summary.majorGpa !== null
            ? `전공필수·전공선택 확정 과목 기준 전공 평점은 ${summary.majorGpa.toFixed(2)} (${summary.majorGpaCredits}학점)입니다.`
            : '전공필수 또는 전공선택으로 분류된 확정 과목이 아직 없어요. 과목 등록 시 이수구분을 함께 지정해 보세요.',
        steps: [
          {
            stepId: 'read-major-gpa',
            toolId: 'getMajorGPA',
            label: '전공 평점 조회',
            status: 'completed',
            input: {},
            evidenceIds: [],
            latencyMs,
          },
        ],
      });
    }

    // 3c. Retake candidates
    if (/재수강\s*후보|재수강할\s*과목|재수강\s*대상/.test(trimmed)) {
      const list = summary.retakeCandidates;
      return this.buildPersonalAnswer({
        query: trimmed,
        scope,
        goalLabel: '내 재수강 후보 분석',
        coreAnswer:
          list.length > 0
            ? `학칙 시행세칙 제7조(C+ 이하) 기준 재수강 후보 과목은 총 ${list.length}개입니다: ${list.map((c: PersonalCourseRecord) => `${c.courseName}(${c.grade}, ${c.credits}학점)`).join(', ')}. 재수강은 한 학기 최대 6학점, 최고 성적 A 이하로 제한됩니다.`
            : '현재 확정 성적 중 C+ 이하 재수강 후보 과목이 없어요.',
        steps: [
          {
            stepId: 'read-retake',
            toolId: 'analyzeRetakeCandidates',
            label: '재수강 후보 분석',
            status: 'completed',
            input: {},
            evidenceIds: ['DKU-2-1-2-ARTICLE-7'],
            latencyMs,
          },
        ],
      });
    }

    // 3d. Graduation progress
    if (/졸업\s*(?:학점|진행률|까지)|취득\s*학점/.test(trimmed)) {
      const gp = summary.graduationProgress;
      return this.buildPersonalAnswer({
        query: trimmed,
        scope,
        goalLabel: '내 졸업학점 진행률 조회',
        coreAnswer:
          gp.targetCredits !== null
            ? `사용자가 설정한 목표(${gp.targetCredits}학점) 대비 현재 취득학점은 ${gp.earnedCredits}학점(${gp.percent}%)이며, 잔여 학점은 ${gp.remainingCredits}학점입니다. 공식 졸업 가능 여부는 포털 졸업자가진단에서 확인해야 합니다.`
            : `현재 등록된 총 취득학점은 ${gp.earnedCredits}학점입니다. MY 단잇에서 본인 학과·입학연도 기준 졸업 목표학점을 설정하면 잔여학점을 계산해 드릴게요.`,
        steps: [
          {
            stepId: 'read-grad-prog',
            toolId: 'getGraduationProgress',
            label: '졸업학점 진행률 조회',
            status: 'completed',
            input: {},
            evidenceIds: ['DKU-2-1-1-ARTICLE-47'],
            latencyMs,
          },
        ],
      });
    }

    // 3e. Semester grades
    if (/학기\s*성적|성적\s*(?:보여|목록|조회)/.test(trimmed)) {
      const yrMatch = trimmed.match(/(20\d{2})\s*년?/);
      const semMatch = trimmed.match(/여름\s*계절학기|겨울\s*계절학기|1\s*학기|2\s*학기/);
      const filtered = summary.semesterSummaries.filter(
        (s) =>
          (!yrMatch || s.academicYear === Number(yrMatch[1])) &&
          (!semMatch || s.semester === semMatch[0].replace(/\s+/g, ''))
      );
      if (filtered.length === 0) {
        return this.buildPersonalAnswer({
          query: trimmed,
          scope,
          goalLabel: '학기별 성적 조회',
          coreAnswer: '해당 학기에 등록된 성적 기록이 아직 없어요.',
          steps: [
            {
              stepId: 'read-sem',
              toolId: 'getSemesterGrades',
              label: '학기별 성적 조회',
              status: 'completed',
              input: {},
              evidenceIds: [],
              latencyMs,
            },
          ],
        });
      }
      const desc = filtered
        .map(
          (s) =>
            `${s.academicYear}년 ${s.semester}: 평점 ${s.semesterGpa !== null ? s.semesterGpa.toFixed(2) : '산정 불가'} (${s.courses.map((c) => `${c.courseName} ${c.grade}`).join(', ')})`
        )
        .join(' / ');
      return this.buildPersonalAnswer({
        query: trimmed,
        scope,
        goalLabel: '학기별 성적 조회',
        coreAnswer: desc,
        steps: [
          {
            stepId: 'read-sem',
            toolId: 'getSemesterGrades',
            label: '학기별 성적 조회',
            status: 'completed',
            input: {},
            evidenceIds: [],
            latencyMs,
          },
        ],
      });
    }

    return null;
  }
}
