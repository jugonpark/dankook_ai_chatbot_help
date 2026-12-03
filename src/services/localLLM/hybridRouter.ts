import type { AIMode, LocalLLMStatus } from '../../types/localLLM';
import type { StructuredAnswer } from '../../types/regulation';

export interface HybridRouteDecision {
  useLocalLLM: boolean;
  reason: string;
}

const COMPLEX_QUERY_RE = /(?:인데|이고|하면서|동시에|같이|둘\s*다|차이|비교|어떻게\s*하는\s*게|추천|고민|헷갈|복잡|설명해\s*줘)/;

/**
 * Hybrid Routing Policy (Phase 5 Section 11):
 * - Always keeps Fast Mode (Phase 4) for simple lookups, exact article numbers,
 *   GPA tool calls, verified comparison tables, source requests, greetings, and ungrounded refusals.
 * - Routes to Local LLM ONLY when:
 *   1. User explicitly enabled 'local-ai' or 'advanced-ai'
 *   2. Model status is 'ready'
 *   3. Grounded facts exist AND query benefits from natural conversational synthesis
 */
export function decideHybridRoute(params: {
  mode: AIMode;
  llmStatus: LocalLLMStatus;
  query: string;
  phase4Answer: StructuredAnswer;
}): HybridRouteDecision {
  const { mode, llmStatus, query, phase4Answer } = params;

  if (mode === 'fast') {
    return { useLocalLLM: false, reason: '빠른 대화 모드(Phase 4) 선택됨' };
  }
  if (llmStatus !== 'ready') {
    return { useLocalLLM: false, reason: `로컬 AI 미준비 상태(${llmStatus}) — Phase 4 폴백` };
  }

  const policy = phase4Answer.conversationMeta?.policyAction;
  if (
    policy === 'GREET' ||
    policy === 'THANK' ||
    policy === 'OUT_OF_SCOPE' ||
    policy === 'CLARIFY_SLOT' ||
    policy === 'RUN_TOOL' ||
    policy === 'SHOW_SOURCE'
  ) {
    return { useLocalLLM: false, reason: `결정론적 정책(${policy}) — Phase 4 우선 처리` };
  }

  if (!phase4Answer.isGrounded || !phase4Answer.primaryArticle) {
    return { useLocalLLM: false, reason: '공식 근거 부족 — 환각 방지를 위해 기본 안내 유지' };
  }

  // Exact article number lookup -> Phase 4 is instantaneous and exact
  if (phase4Answer.hits[0]?.exactMatch) {
    return { useLocalLLM: false, reason: '정확한 조항 번호 직접 조회 — Phase 4 우선 처리' };
  }

  // Route complex, multi-condition, comparative, or longer conversational queries to Local LLM
  const isComplex =
    query.length >= 22 ||
    COMPLEX_QUERY_RE.test(query) ||
    phase4Answer.secondaryArticles.length >= 2 ||
    policy === 'COMPARE_SYSTEMS' ||
    policy === 'FOLLOW_UP_CONTEXT';

  if (isComplex) {
    return { useLocalLLM: true, reason: '복합·맥락형 질문 — 근거 기반 로컬 AI 자연어 설명 적용' };
  }

  return { useLocalLLM: false, reason: '단순 명확한 규정 질의 — Phase 4 고속 응답 유지' };
}
