import type { AgentPlan, AgentState, ToolId } from '../../types/agent';
import type { ExtractedEntities } from '../../types/conversation';
import type { Article, AudienceScope, StructuredAnswer } from '../../types/regulation';
import type { RetrievalDelegate } from '../conversation/conversationEngine';
import { buildAgentPlan, MAX_PLAN_REVISIONS, validateProposedPlan } from './agentPlanner';
import { analyzeUserGoal } from './goalAnalyzer';
import { aggregateAgentResults } from './resultAggregator';
import { executeAgentPlan } from './toolExecutor';

const SLOT_LABELS_KO: Record<string, string> = {
  currentGpaCredits: '현재 평점 반영 이수학점 (P/F 제외)',
  currentGpa: '현재 누적 평점 (4.5 만점)',
  targetGpa: '목표 누적 평점',
  remainingGpaCredits: '앞으로 남은 평점 반영 학점',
  retakeCredits: '재수강·포기 대상 과목 학점 (예: 3학점 또는 6학점)',
  earnedCredits: '현재까지 취득한 총 학점',
};

export interface AgentTurnOptions {
  conversationId: string;
  query: string;
  scope: AudienceScope;
  entities: ExtractedEntities;
  retrieve: RetrievalDelegate;
  signal?: AbortSignal;
  proposedPlan?: unknown; // Optional Local LLM-generated JSON plan (must pass strict validation)
  onBeforeExecuteTool?: (toolId: ToolId, input: Record<string, unknown>) => void;
}

export class AgentOrchestrator {
  private states = new Map<string, AgentState>();
  private resets = new Map<string, number>();
  private generation = 0;
  private articleMap: Map<string, Article>;

  constructor(articleMap: Map<string, Article>) {
    this.articleMap = articleMap;
  }

  public getState(conversationId: string): AgentState | undefined {
    return this.states.get(conversationId);
  }

  public forkSession(conversationId: string): AgentOrchestrator {
    const draft = new AgentOrchestrator(this.articleMap);
    const state = this.states.get(conversationId);
    if (state) draft.states.set(conversationId, structuredClone(state));
    return draft;
  }

  public restoreSession(conversationId: string, state?: AgentState): void {
    this.resetSession(conversationId);
    if (state) this.states.set(conversationId, structuredClone(state));
  }

  public resetSession(conversationId: string): void {
    this.resets.set(conversationId, (this.resets.get(conversationId) ?? 0) + 1);
    this.states.delete(conversationId);
  }

  public clearAll(): void {
    this.generation++;
    this.resets.clear();
    this.states.clear();
  }

  public cancelSession(conversationId: string): void {
    const prev = this.states.get(conversationId);
    if (prev) {
      this.states.set(conversationId, {
        ...prev,
        executionStatus: 'cancelled',
        cancellationState: true,
        pendingSteps: [],
      });
    }
  }

  /**
   * Attempts to handle a goal-oriented multi-step request via the bounded Agent pipeline.
   * Returns `null` for simple single-turn queries so the standard Phase 4/5.8 engine handles them directly.
   */
  public async tryHandleTurn(opts: AgentTurnOptions): Promise<StructuredAnswer | null> {
    const generation = this.generation;
    const reset = this.resets.get(opts.conversationId) ?? 0;
    const t0 = performance.now();
    const prevState = this.states.get(opts.conversationId);

    const analysis = analyzeUserGoal({
      query: opts.query,
      scope: opts.scope,
      entities: opts.entities,
      existingAgentState: prevState,
    });

    if (!analysis.shouldUseAgent) {
      return null;
    }

    // 1. Security / forbidden action block
    if (analysis.blockedReason) {
      this.states.delete(opts.conversationId);
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      return {
        query: opts.query,
        scope: opts.scope,
        mode: 'lexical-only',
        confidence: 'none',
        latencyMs,
        isGrounded: false,
        coreAnswer:
          analysis.blockedMessage ?? '허용되지 않은 요청은 실행할 수 없습니다.',
        audienceLabel: '보안·안전 정책 안내',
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
          '등록된 공식 학사 도구 allowlist 외의 함수 호출이나 외부 포털 자동 작업은 차단됩니다.',
        ],
        suggestedQuestions: [
          '현재 평점 3.5(90학점)인데 남은 30학점으로 3.8 가능할까?',
          '학교에서 무료로 쓸 수 있는 학생 혜택 정리해줘',
        ],
        officialSourceUrl: 'https://rule.dankook.ac.kr/',
        hits: [],
        agentMeta: {
          usedAgent: true,
          goal: 'regulation_comparison',
          goalLabel: analysis.goalLabel,
          plannerSource: 'rule_planner',
          executionStatus: 'failed',
          executedSteps: [],
          validationPassed: false,
          fallbackTriggered: true,
          fallbackReason: analysis.blockedReason,
          totalLatencyMs: latencyMs,
        },
      };
    }

    // 2. User cancellation
    if (analysis.isCancellation) {
      this.cancelSession(opts.conversationId);
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      return {
        query: opts.query,
        scope: opts.scope,
        mode: 'lexical-only',
        confidence: 'high',
        latencyMs,
        isGrounded: true,
        coreAnswer: '진행 중이던 맞춤 분석을 취소했어요. 다른 학칙이나 대학생활 질문을 편하게 물어보세요.',
        audienceLabel: '실행 취소 완료',
        needsScopeClarification: false,
        conditions: [],
        exceptions: [],
        primaryArticle: null,
        secondaryArticles: [],
        relatedArticles: [],
        tables: [],
        revisionDate: null,
        effectiveDate: null,
        additionalNotes: [],
        suggestedQuestions: ['C+ 재수강 기준 알려줘', '무료 MS 365 설치 방법 알려줘'],
        officialSourceUrl: 'https://rule.dankook.ac.kr/',
        hits: [],
        agentMeta: {
          usedAgent: true,
          goal: analysis.goal ?? 'target_gpa',
          goalLabel: '실행 취소',
          plannerSource: 'rule_planner',
          executionStatus: 'cancelled',
          executedSteps: [],
          validationPassed: true,
          fallbackTriggered: false,
          totalLatencyMs: latencyMs,
        },
      };
    }

    if (!analysis.goal) return null;

    // 3. Merge collected inputs (preserve prior slots only if same goal)
    const sameGoalPrev =
      prevState && prevState.activeGoal === analysis.goal ? prevState : undefined;
    const collectedInputs: Record<string, number | string | boolean> = {
      ...(sameGoalPrev?.collectedInputs ?? {}),
      ...analysis.extractedParams,
    };
    if (collectedInputs.retakeCredits !== undefined && collectedInputs.waiveCredits === undefined) {
      collectedInputs.waiveCredits = collectedInputs.retakeCredits;
    }

    const nextRevision = analysis.isParameterUpdate
      ? Math.min(MAX_PLAN_REVISIONS, (sameGoalPrev?.revisionCount ?? 0) + 1)
      : 0;

    // 4. Plan creation (validate optional LLM plan first; fallback cleanly to deterministic rule planner)
    let plan: AgentPlan;
    let missingInputs: string[];

    if (opts.proposedPlan) {
      const checked = validateProposedPlan(opts.proposedPlan, 'local_llm_planner');
      if (checked.valid && checked.plan) {
        plan = checked.plan;
        missingInputs = plan.requiredInputs.filter((k) => collectedInputs[k] === undefined);
      } else {
        const built = buildAgentPlan({
          goal: analysis.goal,
          goalLabel: analysis.goalLabel,
          query: opts.query,
          scope: opts.scope,
          collectedInputs,
          revisionCount: nextRevision,
        });
        plan = built.plan;
        missingInputs = built.missingInputs;
      }
    } else {
      const built = buildAgentPlan({
        goal: analysis.goal,
        goalLabel: analysis.goalLabel,
        query: opts.query,
        scope: opts.scope,
        collectedInputs,
        revisionCount: nextRevision,
      });
      plan = built.plan;
      missingInputs = built.missingInputs;
    }

    // 5. Missing required slots -> ask ONLY for missing values (never invent user numbers!)
    if (missingInputs.length > 0) {
      const missingText = missingInputs.map((k) => SLOT_LABELS_KO[k] ?? k).join(', ');
      const state: AgentState = {
        conversationId: opts.conversationId,
        activeGoal: plan.goal,
        pendingPlan: plan,
        completedSteps: [],
        pendingSteps: plan.steps,
        requiredInputs: plan.requiredInputs,
        collectedInputs,
        toolResults: {},
        evidenceIds: [],
        executionStatus: 'awaiting_input',
        cancellationState: false,
        revisionCount: nextRevision,
      };
      this.states.set(opts.conversationId, state);

      const latencyMs = Math.max(1, Math.round(performance.now() - t0));
      return {
        query: opts.query,
        scope: opts.scope,
        mode: 'lexical-only',
        confidence: 'high',
        latencyMs,
        isGrounded: true,
        coreAnswer: `${plan.goalLabel}을 정확하게 계산하려면 **${missingText}** 정보가 추가로 필요해요. (예: "현재 90학점, 평점 3.8이고 남은 학점은 30학점이야")`,
        audienceLabel: '추가 조건 확인',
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
          '임의의 가정값으로 계산하지 않고, 입력해 주신 실제 학점·평점 조건으로만 계산합니다.',
        ],
        suggestedQuestions: ['현재 90학점, 남은 30학점이야', '취소'],
        officialSourceUrl: 'https://rule.dankook.ac.kr/',
        hits: [],
        agentMeta: {
          usedAgent: true,
          goal: plan.goal,
          goalLabel: plan.goalLabel,
          plannerSource: plan.plannerSource,
          executionStatus: 'awaiting_input',
          executedSteps: [],
          missingInputs,
          validationPassed: true,
          fallbackTriggered: false,
          totalLatencyMs: latencyMs,
        },
      };
    }

    // 6. Execute allowlisted tools (parallel independent + sequential dependent)
    const records = await executeAgentPlan(plan, {
      articleMap: this.articleMap,
      retrieve: opts.retrieve,
      scope: opts.scope,
      stateInputs: collectedInputs,
      signal: opts.signal,
      onBeforeExecute: opts.onBeforeExecuteTool,
    });
    if (generation !== this.generation || reset !== (this.resets.get(opts.conversationId) ?? 0)) return null;

    const totalLatencyMs = Math.max(1, Math.round(performance.now() - t0));

    // Check if cancelled mid-flight
    if (opts.signal?.aborted || records.some((r) => r.status === 'cancelled')) {
      this.cancelSession(opts.conversationId);
      return {
        query: opts.query,
        scope: opts.scope,
        mode: 'lexical-only',
        confidence: 'none',
        latencyMs: totalLatencyMs,
        isGrounded: false,
        coreAnswer: '요청하신 분석 실행이 중단되었습니다.',
        audienceLabel: '실행 중단',
        needsScopeClarification: false,
        conditions: [],
        exceptions: [],
        primaryArticle: null,
        secondaryArticles: [],
        relatedArticles: [],
        tables: [],
        revisionDate: null,
        effectiveDate: null,
        additionalNotes: [],
        suggestedQuestions: [],
        officialSourceUrl: 'https://rule.dankook.ac.kr/',
        hits: [],
        agentMeta: {
          usedAgent: true,
          goal: plan.goal,
          goalLabel: plan.goalLabel,
          plannerSource: plan.plannerSource,
          executionStatus: 'cancelled',
          executedSteps: records,
          validationPassed: true,
          fallbackTriggered: false,
          totalLatencyMs,
        },
      };
    }

    // 7. Aggregate & Validate
    const { answer, validation } = aggregateAgentResults({
      query: opts.query,
      scope: opts.scope,
      plan,
      records,
      articleMap: this.articleMap,
      totalLatencyMs,
    });

    // Save AgentState for follow-up modifications ("아니 3.8 말고 3.9로 다시 계산해줘")
    this.states.set(opts.conversationId, {
      conversationId: opts.conversationId,
      activeGoal: plan.goal,
      pendingPlan: plan,
      completedSteps: records,
      pendingSteps: [],
      requiredInputs: plan.requiredInputs,
      collectedInputs,
      toolResults: Object.fromEntries(records.map((r) => [r.stepId, r.output])),
      evidenceIds: [...new Set(records.flatMap((r) => r.evidenceIds))],
      executionStatus: validation.passed ? 'completed' : 'failed',
      cancellationState: false,
      revisionCount: nextRevision,
    });

    return answer;
  }
}
