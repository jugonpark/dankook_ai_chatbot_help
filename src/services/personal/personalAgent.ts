import type { AgentInteractiveCard, ToolExecutionRecord } from '../../types/agent';
import type {
  PendingCourseMutation,
  PersonalCourseRecord,
} from '../../types/personal';
import type { AudienceScope, StructuredAnswer } from '../../types/regulation';
import { computePersonalAcademicSummary } from './academicMetrics';
import { parseNaturalLanguageCourseCommand } from './nlCourseParser';
import { normalizeCourseKey, PersonalAcademicRepository } from './personalDb';

const CONFIRM_RE = /^(?:확인|저장|저장해|저장해줘|등록해|등록해줘|응|네|예|오케이|ok)[!?.~\s]*$/i;
const CANCEL_RE = /^(?:취소|취소해|취소해줘|안\s*할래|그만|아니|아니요)[!?.~\s]*$/;

export class PersonalAgentController {
  private repo: PersonalAcademicRepository;
  private pendingMutations = new Map<string, PendingCourseMutation>();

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
      officialSourceUrl: 'https://portal.dankook.ac.kr/',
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
    scope: AudienceScope = 'undergraduate'
  ): Promise<StructuredAnswer | null> {
    const pending = this.pendingMutations.get(conversationId);
    if (!pending) return null;
    this.pendingMutations.delete(conversationId);

    const t0 = performance.now();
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
    scope: AudienceScope = 'undergraduate'
  ): StructuredAnswer | null {
    const pending = this.pendingMutations.get(conversationId);
    if (!pending) return null;
    this.pendingMutations.delete(conversationId);
    return this.buildPersonalAnswer({
      query: '성적 변경 취소',
      scope,
      goalLabel: '성적 변경 취소',
      coreAnswer: '요청하신 성적 변경을 취소했어요. 로컬 데이터베이스는 변경되지 않았습니다.',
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
  }): Promise<StructuredAnswer | null> {
    const { conversationId, query, scope } = params;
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
          mutationId: `mut-${Date.now()}`,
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
          mutationId: `mut-${Date.now()}`,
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
          mutationId: `mut-${Date.now()}`,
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
