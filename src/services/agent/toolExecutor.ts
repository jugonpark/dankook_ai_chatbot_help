import type {
  ActionPlanItem,
  AgentPlan,
  AgentPlanStep,
  ToolExecutionRecord,
  ToolId,
} from '../../types/agent';
import type { LifeSearchHit } from '../../types/life';
import type { Article, AudienceScope } from '../../types/regulation';
import type { RetrievalDelegate } from '../conversation/conversationEngine';
import { matchComparisonSpec } from '../conversation/responseTemplates';
import {
  calculateNextSemesterGpa,
  calculateRequiredGradeForTarget,
  GRADE_POINTS,
  roundGpa,
  simulateCreditWaiver,
  simulateRetake,
  type CourseItem,
  type LetterGrade,
} from '../gpaCalculator';
import { AGENT_TOOL_REGISTRY, isAllowlistedTool } from './toolRegistry';

export interface ToolExecutionContext {
  articleMap: Map<string, Article>;
  retrieve: RetrievalDelegate;
  scope: AudienceScope;
  stateInputs: Record<string, number | string | boolean>;
  signal?: AbortSignal;
  // Optional failure injection hook for deterministic testing of tool failures
  onBeforeExecute?: (toolId: ToolId, input: Record<string, unknown>) => void;
}

interface RawToolOutput {
  ok: boolean;
  summary: string;
  evidenceIds: string[];
  assumptions: string[];
  data?: Record<string, unknown>;
}

async function runWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) {
    throw new Error('AGENT_CANCELLED');
  }
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`TOOL_TIMEOUT_${timeoutMs}ms`)), timeoutMs);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('AGENT_CANCELLED'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    promise
      .then((val) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      });
  });
}

function buildSyntheticCoursesForSimulation(
  currentGpaCredits: number,
  currentGpa: number,
  targetCredits: number,
  oldGrade: LetterGrade
): CourseItem[] {
  const oldPt = oldGrade === 'P' || oldGrade === 'NP' ? 2.5 : GRADE_POINTS[oldGrade];
  const restCredits = Math.max(0, currentGpaCredits - targetCredits);
  const totalPoints = currentGpa * currentGpaCredits;
  const restPoints = Math.max(0, totalPoints - oldPt * targetCredits);
  const restGpa = restCredits > 0 ? Math.min(4.5, Math.max(0, restPoints / restCredits)) : currentGpa;

  // Approximate rest courses cleanly using exact total quality points via a weighted base bucket
  // while keeping the target course exact for simulateRetake / simulateCreditWaiver
  const courses: CourseItem[] = [
    {
      id: 'target-course',
      name: `대상 과목 (${targetCredits}학점, ${oldGrade})`,
      credits: targetCredits,
      grade: oldGrade,
    },
  ];
  if (restCredits > 0) {
    // Map restGpa to closest letter grade only for display; exact math is computed below too
    const closestGrade: Exclude<LetterGrade, 'P' | 'NP'> =
      restGpa >= 4.25
        ? 'A+'
        : restGpa >= 3.75
          ? 'A'
          : restGpa >= 3.25
            ? 'B+'
            : restGpa >= 2.75
              ? 'B'
              : restGpa >= 2.25
                ? 'C+'
                : 'C';
    courses.push({
      id: 'rest-courses',
      name: '기타 이수 과목',
      credits: restCredits,
      grade: closestGrade,
    });
  }
  return courses;
}

async function dispatchAllowlistedTool(
  toolId: ToolId,
  input: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<RawToolOutput> {
  switch (toolId) {
    case 'searchRegulations': {
      const query = String(input.query);
      const scope = (input.scope as AudienceScope) ?? ctx.scope;
      const ans = await ctx.retrieve(query, scope, {});
      const ids = [
        ...(ans.primaryArticle ? [ans.primaryArticle.id] : []),
        ...ans.secondaryArticles.map((a) => a.id),
      ];
      return {
        ok: true,
        summary: ans.coreAnswer,
        evidenceIds: ids,
        assumptions: [],
        data: { answer: ans },
      };
    }

    case 'searchCampusLife':
    case 'findScholarships':
    case 'findStudentBenefits':
    case 'findAcademicService': {
      const query = String(input.query ?? '학생 혜택');
      const scope = (input.scope as AudienceScope) ?? ctx.scope;
      const ans = await ctx.retrieve(query, scope, {});
      let lifeItems: LifeSearchHit[] = ans.lifeItems ?? [];
      if (toolId === 'findScholarships') {
        const filtered = lifeItems.filter((l) => l.item.type === 'scholarship');
        if (filtered.length > 0) lifeItems = filtered;
      } else if (toolId === 'findStudentBenefits') {
        const filtered = lifeItems.filter((l) => l.item.type === 'student_benefit');
        if (filtered.length > 0) lifeItems = filtered;
      }
      const evidenceIds = lifeItems.map((l) => l.item.id);
      const assumptions =
        toolId === 'findScholarships'
          ? [
              '현재 학기 장학금 신청 기간 및 개인별 소득분위·선발 여부는 단국대 포털 장학 공지에서 최종 확인해야 합니다.',
            ]
          : [];
      return {
        ok: true,
        summary:
          lifeItems.length > 0
            ? lifeItems.map((l) => `${l.item.title}: ${l.item.summary}`).join(' / ')
            : ans.coreAnswer,
        evidenceIds,
        assumptions,
        data: { lifeItems, answer: ans },
      };
    }

    case 'calculateGPA': {
      const currentGpaCredits = Number(input.currentGpaCredits);
      const currentGpa = Number(input.currentGpa);
      const nextGpaCredits = Number(input.nextGpaCredits);
      const expectedNextGpa = Number(input.expectedNextGpa);
      const passFailCredits = Number(input.passFailCredits ?? 0);

      const totalGpaCredits = currentGpaCredits + nextGpaCredits;
      const projected = roundGpa(
        (currentGpa * currentGpaCredits + expectedNextGpa * nextGpaCredits) / totalGpaCredits
      );
      const dummyCalc = calculateNextSemesterGpa(currentGpa, currentGpaCredits, []);
      return {
        ok: true,
        summary: `평점 반영 총 ${totalGpaCredits}학점 기준 예상 누적 평점은 ${projected.toFixed(2)}입니다 (P/F ${passFailCredits}학점은 평점 분모에서 제외, 졸업 취득학점에만 합산).`,
        evidenceIds: ['DKU-2-1-2-ARTICLE-12'],
        assumptions: [
          '입력한 학점은 P/F를 제외한 평점 산정 학점 기준으로 가정했습니다.',
          `기준 누적 평점(${dummyCalc.projectedGpa.toFixed(2)})에서 신규 수강 ${nextGpaCredits}학점을 가중평균했습니다.`,
        ],
        data: { projectedGpa: projected, totalGpaCredits, passFailCredits },
      };
    }

    case 'calculateTargetGPA': {
      const currentGpaCredits = Number(input.currentGpaCredits);
      const currentGpa = Number(input.currentGpa);
      const targetGpa = Number(input.targetGpa);
      const remainingGpaCredits = Number(input.remainingGpaCredits);

      const res = calculateRequiredGradeForTarget(
        currentGpa,
        currentGpaCredits,
        targetGpa,
        remainingGpaCredits
      );
      return {
        ok: true,
        summary: res.message,
        evidenceIds: ['DKU-2-1-2-ARTICLE-12', 'DKU-2-1-2-ARTICLE-7', 'DKU-2-1-2-ARTICLE-7-3'],
        assumptions: [
          '평점 산정 학점(P/F 제외) 기준의 단순 신규 수강 가중평균 계산입니다.',
          '재수강(한 학기 최대 6학점, 최고 A 상한)이나 학점포기(총 6학점, 취득학점 차감)를 병행하면 필요 평점이 달라질 수 있습니다.',
        ],
        data: {
          currentGpa,
          currentGpaCredits,
          targetGpa,
          remainingGpaCredits,
          requiredGpa: res.requiredGpa,
          achievable: res.achievable,
        },
      };
    }

    case 'simulateRetake': {
      const currentGpaCredits = Number(input.currentGpaCredits);
      const currentGpa = Number(input.currentGpa);
      const retakeCredits = Number(input.retakeCredits);
      const oldGrade = (input.oldGrade as LetterGrade) ?? 'C+';
      const targetGrade = (input.targetGrade as Exclude<LetterGrade, 'P' | 'NP'>) ?? 'A';
      const isGraduationDeferred = Boolean(input.isGraduationDeferred);

      // Run official rule validator via simulateRetake (checks C+ limit, A cap, 6-credit semester limit, deferral ban)
      const courses = buildSyntheticCoursesForSimulation(
        currentGpaCredits,
        currentGpa,
        retakeCredits,
        oldGrade
      );
      const ruleSim = simulateRetake(
        courses,
        [{ courseId: 'target-course', targetGrade }],
        { isGraduationDeferred }
      );

      // Exact continuous GPA delta using user's exact currentGpa & currentGpaCredits
      const oldPt = oldGrade === 'P' || oldGrade === 'NP' ? 2.5 : GRADE_POINTS[oldGrade];
      const cappedTargetPt = Math.min(4.0, GRADE_POINTS[targetGrade]);
      const eligible = !isGraduationDeferred && ['C+', 'C', 'D+', 'D', 'F'].includes(oldGrade);
      const afterGpa = eligible
        ? roundGpa(
            (currentGpa * currentGpaCredits + (cappedTargetPt - oldPt) * retakeCredits) /
              currentGpaCredits
          )
        : currentGpa;
      const deltaGpa = roundGpa(afterGpa - currentGpa);

      return {
        ok: true,
        summary: eligible
          ? `${oldGrade} 과목 ${retakeCredits}학점을 재수강해 A(4.0 상한) 취득 시 예상 평점은 ${currentGpa.toFixed(2)} → ${afterGpa.toFixed(2)} (${deltaGpa >= 0 ? '+' : ''}${deltaGpa.toFixed(2)})이며 졸업 취득학점은 유지됩니다.`
          : ruleSim.warnings[0] ?? '재수강 불가 조건에 해당합니다.',
        evidenceIds: ['DKU-2-1-2-ARTICLE-7'],
        assumptions: [
          `재수강 대상 과목 성적을 ${oldGrade}(${oldPt.toFixed(1)}), 재수강 후 성적을 최고 상한인 A(4.0)로 가정했습니다.`,
          '재수강은 학기당 최대 6학점까지 가능하므로 6학점 초과는 여러 학기에 나누어 수강해야 합니다.',
        ],
        data: {
          beforeGpa: currentGpa,
          afterGpa,
          deltaGpa,
          retakeCredits,
          earnedCreditsDelta: 0,
          warnings: ruleSim.warnings,
        },
      };
    }

    case 'simulateWithdrawal': {
      const currentGpaCredits = Number(input.currentGpaCredits);
      const currentGpa = Number(input.currentGpa);
      const waiveCredits = Number(input.waiveCredits);
      const oldGrade = (input.oldGrade as LetterGrade) ?? 'C+';
      const completedSemesters = Number(input.completedSemesters ?? 4);
      const isExcludedCollege = Boolean(input.isExcludedCollege);
      const isGraduationDeferred = Boolean(input.isGraduationDeferred);

      const courses = buildSyntheticCoursesForSimulation(
        currentGpaCredits,
        currentGpa,
        waiveCredits,
        oldGrade
      );
      const ruleSim = simulateCreditWaiver(courses, ['target-course'], {
        completedSemesters,
        isExcludedCollege,
        isGraduationDeferred,
      });

      const oldPt = oldGrade === 'P' || oldGrade === 'NP' ? 2.5 : GRADE_POINTS[oldGrade];
      const newCredits = Math.max(1, currentGpaCredits - waiveCredits);
      const afterGpa = ruleSim.eligible
        ? roundGpa((currentGpa * currentGpaCredits - oldPt * waiveCredits) / newCredits)
        : currentGpa;
      const deltaGpa = roundGpa(afterGpa - currentGpa);

      return {
        ok: true,
        summary: ruleSim.eligible
          ? `${oldGrade} 과목 ${waiveCredits}학점을 학점포기(W 처리)하면 예상 평점은 ${currentGpa.toFixed(2)} → ${afterGpa.toFixed(2)} (${deltaGpa >= 0 ? '+' : ''}${deltaGpa.toFixed(2)})이며, 졸업 취득학점이 ${waiveCredits}학점 차감됩니다.`
          : ruleSim.warnings[0] ?? '학점포기 불가 조건에 해당합니다.',
        evidenceIds: ['DKU-2-1-2-ARTICLE-7-3'],
        assumptions: [
          `포기 대상 과목 성적을 ${oldGrade}(${oldPt.toFixed(1)}), 4개 학기 이상 이수 및 기존 학점포기 이력 0학점으로 가정했습니다.`,
          '의과·치과·약학대학 학생 및 학사학위취득유예자는 학점포기가 불가합니다.',
        ],
        data: {
          beforeGpa: currentGpa,
          afterGpa,
          deltaGpa,
          waiveCredits,
          earnedCreditsDelta: ruleSim.eligible ? -waiveCredits : 0,
          eligible: ruleSim.eligible,
          warnings: ruleSim.warnings,
        },
      };
    }

    case 'compareRegulations': {
      const query = String(input.query);
      const topics = Array.isArray(input.topics) ? (input.topics as string[]) : [];
      const spec = matchComparisonSpec(query, topics as never[]);
      if (spec) {
        return {
          ok: true,
          summary: spec.summary,
          evidenceIds: spec.articleIds,
          assumptions: [],
          data: { comparisonTable: spec.table, articleIds: spec.articleIds },
        };
      }
      const ans = await ctx.retrieve(query, ctx.scope, {});
      return {
        ok: true,
        summary: ans.coreAnswer,
        evidenceIds: ans.primaryArticle ? [ans.primaryArticle.id] : [],
        assumptions: [],
        data: { answer: ans },
      };
    }

    case 'calculateRemainingCredits': {
      const earnedCredits = Number(input.earnedCredits);
      const scope = (input.scope as AudienceScope) ?? ctx.scope;
      const defaultReq = scope === 'graduate' ? 24 : 130;
      const requiredCredits = Number(input.requiredCredits ?? defaultReq);
      const remaining = Math.max(0, requiredCredits - earnedCredits);
      return {
        ok: true,
        summary: `현재 취득학점 ${earnedCredits}학점 기준, 일반 기준(${requiredCredits}학점) 대비 잔여 학점은 ${remaining}학점입니다. 단, 학과·입학연도별 졸업요구학점이 다르므로 포털 졸업자가진단에서 최종 확인해야 합니다.`,
        evidenceIds:
          scope === 'graduate' ? ['DKU-2-1-4-ARTICLE-6'] : ['DKU-2-1-1-ARTICLE-47'],
        assumptions: [
          `학과 및 입학연도별 세부 기준이 확인되지 않아 ${scope === 'graduate' ? '일반대학원 석사 기본 24학점' : '학부 기본 130학점'} 기준으로 산출했습니다.`,
          '전공필수·교양·졸업논문(인증) 충족 여부는 별도 확인이 필요합니다.',
        ],
        data: { earnedCredits, requiredCredits, remainingCredits: remaining },
      };
    }

    case 'createGraduationChecklist': {
      const scope = (input.scope as AudienceScope) ?? ctx.scope;
      const includeCareer = Boolean(input.includeCareer);
      const items: ActionPlanItem[] =
        scope === 'graduate'
          ? [
              {
                id: 'chk-grad-credits',
                category: 'graduate',
                title: '과정별 최소 취득학점 및 연구지도학점 충족 확인',
                detail: '일반대학원 석사 24학점(연구지도학점 포함 기준), 박사 36학점, 통합 60학점 기준 확인',
                sourceRef: '대학원 학칙 시행세칙 제6조',
              },
              {
                id: 'chk-grad-exam',
                category: 'graduate',
                title: '외국어시험·종합시험 합격 및 논문심사 일정 확인',
                detail: '학위청구논문 제출 자격과 심사위원 구성 요건 확인',
                sourceRef: '대학원 학칙 제40조 / 시행세칙 제19조',
              },
              {
                id: 'chk-grad-portal',
                category: 'graduate',
                title: '단국대 포털 학적·수료/졸업 사정 공지 확인',
                detail: '학과별 내규 및 학기별 논문 제출 마감일 확인',
                officialUrl: 'https://portal.dankook.ac.kr/',
              },
            ]
          : [
              {
                id: 'chk-ug-selfcheck',
                category: 'academic',
                title: '포털 졸업이수 자가진단으로 전공·교양 잔여학점 확인',
                detail: '학과 및 입학연도별 졸업요구학점은 개별 상이하므로 자가진단에서 최종 확인 필수',
                officialUrl: 'https://portal.dankook.ac.kr/',
                sourceRef: '학칙 제47조',
              },
              {
                id: 'chk-ug-thesis',
                category: 'academic',
                title: '졸업논문·졸업시험·졸업인증 요건 확인',
                detail: '소속 학과의 졸업논문 또는 대체 인증 요건 충족 여부 점검',
                sourceRef: '학칙 제47조',
              },
              {
                id: 'chk-ug-defer',
                category: 'academic',
                title: '취업 준비 시 학사학위취득유예(졸업유예) 여부 사전 검토',
                detail: '졸업유예 상태에서는 재수강·학점포기가 불가하므로 성적 정리는 재학 중 완료 필요',
                sourceRef: '학칙 시행세칙 제53조의2 / 제7조',
              },
              ...(includeCareer
                ? [
                    {
                      id: 'chk-career-center',
                      category: 'career' as const,
                      title: '취업진로센터 1:1 진로상담·자소서 첨삭·모의면접 신청',
                      detail: '영웅스토리에서 무료 취업 지원 프로그램 및 채용 설명회 신청',
                      officialUrl: 'https://youngwoong.dankook.ac.kr/',
                      sourceRef: 'DKU 취업진로센터 안내',
                    },
                  ]
                : []),
            ];

      return {
        ok: true,
        summary: `${scope === 'graduate' ? '대학원 학위취득' : '학부 졸업'} 공식 규정 기반 ${items.length}개 점검 항목을 구성했습니다.`,
        evidenceIds:
          scope === 'graduate'
            ? ['DKU-2-1-4-ARTICLE-6', 'DKU-2-1-3-ARTICLE-40']
            : ['DKU-2-1-1-ARTICLE-47', 'DKU-2-1-2-ARTICLE-53-2'],
        assumptions: [
          '학과·입학연도별 세부 내규가 확보되지 않았으므로 최종 졸업 가능 여부는 포털 졸업자가진단에서 확인해야 합니다.',
        ],
        data: { actionItems: items },
      };
    }

    case 'createActionPlan': {
      const scope = (input.scope as AudienceScope) ?? ctx.scope;
      return {
        ok: true,
        summary: `${scope === 'graduate' ? '대학원' : '학부'} 공식 근거와 교내 지원 서비스를 통합한 단계별 행동 계획을 생성했습니다.`,
        evidenceIds:
          scope === 'graduate' ? ['DKU-2-1-4-ARTICLE-6'] : ['DKU-2-1-1-ARTICLE-47'],
        assumptions: [],
        data: { created: true },
      };
    }

    default: {
      return {
        ok: false,
        summary: '개인 학사 데이터 도구는 PersonalAgentController를 통해 명시적 확인 후 실행됩니다.',
        evidenceIds: [],
        assumptions: [],
      };
    }
  }
}

function resolveStepInput(
  step: AgentPlanStep,
  stateInputs: Record<string, number | string | boolean>
): Record<string, unknown> {
  const input: Record<string, unknown> = { ...(step.arguments ?? {}) };
  if (step.argumentsFromState) {
    for (const key of step.argumentsFromState) {
      if (stateInputs[key] !== undefined) {
        input[key] = stateInputs[key];
      }
    }
  }
  return input;
}

/**
 * Executes an AgentPlan with strict allowlist enforcement, Zod input/output validation,
 * per-tool timeout, AbortSignal cancellation, and parallel execution of independent steps.
 */
export async function executeAgentPlan(
  plan: AgentPlan,
  ctx: ToolExecutionContext
): Promise<ToolExecutionRecord[]> {
  const records = new Map<string, ToolExecutionRecord>();
  const remaining = [...plan.steps];

  while (remaining.length > 0) {
    if (ctx.signal?.aborted) {
      for (const s of remaining) {
        records.set(s.stepId, {
          stepId: s.stepId,
          toolId: s.toolId,
          label: s.label,
          status: 'cancelled',
          input: {},
          evidenceIds: [],
          error: '사용자에 의해 실행이 취소되었습니다.',
          latencyMs: 0,
        });
      }
      break;
    }

    // Find runnable batch whose dependencies are all completed
    const ready: AgentPlanStep[] = [];
    const blockedByDepFailure: AgentPlanStep[] = [];

    for (const step of remaining) {
      const deps = step.dependsOn ?? [];
      const depFailed = deps.some((d) => {
        const rec = records.get(d);
        return rec && rec.status !== 'completed';
      });
      if (depFailed) {
        blockedByDepFailure.push(step);
        continue;
      }
      const depsMet = deps.every((d) => records.get(d)?.status === 'completed');
      if (depsMet) ready.push(step);
    }

    for (const skipped of blockedByDepFailure) {
      records.set(skipped.stepId, {
        stepId: skipped.stepId,
        toolId: skipped.toolId,
        label: skipped.label,
        status: 'skipped',
        input: {},
        evidenceIds: [],
        error: '선행 도구 검증 실패로 실행이 건너뛰어졌습니다.',
        latencyMs: 0,
      });
      const idx = remaining.indexOf(skipped);
      if (idx >= 0) remaining.splice(idx, 1);
    }

    if (ready.length === 0) break;

    for (const s of ready) {
      const idx = remaining.indexOf(s);
      if (idx >= 0) remaining.splice(idx, 1);
    }

    // Execute independent steps in parallel
    await Promise.all(
      ready.map(async (step) => {
        const t0 = performance.now();
        const rawInput = resolveStepInput(step, ctx.stateInputs);

        if (!isAllowlistedTool(step.toolId)) {
          records.set(step.stepId, {
            stepId: step.stepId,
            toolId: step.toolId,
            label: step.label,
            status: 'blocked',
            input: rawInput,
            evidenceIds: [],
            error: `허용 목록에 없는 도구(${step.toolId})는 실행할 수 없습니다.`,
            latencyMs: Math.max(1, Math.round(performance.now() - t0)),
          });
          return;
        }

        const def = AGENT_TOOL_REGISTRY[step.toolId];
        const parsedIn = def.inputSchema.safeParse(rawInput);
        if (!parsedIn.success) {
          records.set(step.stepId, {
            stepId: step.stepId,
            toolId: step.toolId,
            label: step.label,
            status: 'failed',
            input: rawInput,
            evidenceIds: [],
            error: `입력값 검증 실패: ${parsedIn.error.issues.map((i) => `${i.path.join('.')}(${i.message})`).join(', ')}`,
            latencyMs: Math.max(1, Math.round(performance.now() - t0)),
          });
          return;
        }

        try {
          ctx.onBeforeExecute?.(step.toolId, parsedIn.data as Record<string, unknown>);
          const out = await runWithTimeout(
            dispatchAllowlistedTool(step.toolId, parsedIn.data as Record<string, unknown>, ctx),
            def.timeout,
            ctx.signal
          );
          const parsedOut = def.outputSchema.safeParse(out);
          if (!parsedOut.success) {
            records.set(step.stepId, {
              stepId: step.stepId,
              toolId: step.toolId,
              label: step.label,
              status: 'failed',
              input: parsedIn.data as Record<string, unknown>,
              evidenceIds: [],
              error: '도구 출력 스키마 검증에 실패했습니다.',
              latencyMs: Math.max(1, Math.round(performance.now() - t0)),
            });
            return;
          }

          records.set(step.stepId, {
            stepId: step.stepId,
            toolId: step.toolId,
            label: step.label,
            status: 'completed',
            input: parsedIn.data as Record<string, unknown>,
            output: out,
            evidenceIds: out.evidenceIds,
            assumptions: out.assumptions,
            latencyMs: Math.max(1, Math.round(performance.now() - t0)),
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          records.set(step.stepId, {
            stepId: step.stepId,
            toolId: step.toolId,
            label: step.label,
            status: msg === 'AGENT_CANCELLED' ? 'cancelled' : 'failed',
            input: parsedIn.data as Record<string, unknown>,
            evidenceIds: [],
            error: msg === 'AGENT_CANCELLED' ? '사용자에 의해 취소되었습니다.' : msg,
            latencyMs: Math.max(1, Math.round(performance.now() - t0)),
          });
        }
      })
    );
  }

  return plan.steps
    .map((s) => records.get(s.stepId))
    .filter((r): r is ToolExecutionRecord => Boolean(r));
}
