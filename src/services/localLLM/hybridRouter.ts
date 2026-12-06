import type { AIMode, LocalLLMStatus } from '../../types/localLLM';
import type { StructuredAnswer } from '../../types/regulation';

export interface HybridRouteDecision {
  useLocalLLM: boolean;
  useLLMQueryUnderstanding: boolean;
  reason: string;
}

const COMPLEX_QUERY_RE = /(?:인데|이고|하면서|동시에|같이|둘\s*다|차이|비교|어떻게\s*하는\s*게|추천|고민|헷갈|복잡|설명해\s*줘|만\s*있는데|중에도)/;

/**
 * Hybrid Routing Policy (Conversational RAG 2.0):
 * - 'fast': Rule-based Query Understanding + Hybrid RAG + Question-Focused deterministic Answer Composer.
 * - 'local-ai': Local LLM natural synthesis for complex/contextual/multi-condition queries (bounded 1 retry).
 * - 'advanced-ai': Local LLM Query Understanding (schema-validated, rule fallback) + Multi-evidence synthesis + 3-layer validation.
 */
export function decideHybridRoute(params: {
  mode: AIMode;
  llmStatus: LocalLLMStatus;
  query: string;
  phase4Answer: StructuredAnswer;
}): HybridRouteDecision {
  const { mode, llmStatus, query, phase4Answer } = params;

  if (mode === 'fast') {
    return {
      useLocalLLM: false,
      useLLMQueryUnderstanding: false,
      reason: '빠른 대화 모드 — 규칙 기반 질문 이해 + 질문 중심 결정론적 답변',
    };
  }
  if (llmStatus !== 'ready') {
    return {
      useLocalLLM: false,
      useLLMQueryUnderstanding: false,
      reason: `로컬 AI 미준비 상태(${llmStatus}) — 질문 중심 기본 엔진 폴백`,
    };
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
    return {
      useLocalLLM: false,
      useLLMQueryUnderstanding: false,
      reason: `결정론적 정책(${policy}) — 정확도 우선 처리`,
    };
  }

  // P0-3: Route by direct answer evidence sufficiency, NOT by requiring primaryArticle!
  // Valid official life items or verified notices alone are sufficient; conversely,
  // an unrelated article with unsupported sufficiency must NOT trigger confident LLM generation.
  const sufficiency = phase4Answer.conversationMeta?.evidenceSufficiency;
  const evidenceUnits = phase4Answer.conversationMeta?.evidenceUnits ?? [];
  const hasOfficialEvidence =
    Boolean(phase4Answer.primaryArticle) ||
    evidenceUnits.length > 0 ||
    (phase4Answer.lifeItems?.length ?? 0) > 0;

  if (sufficiency?.overallStatus === 'unsupported') {
    return {
      useLocalLLM: false,
      useLLMQueryUnderstanding: false,
      reason: '질문에 대한 직접 답변 근거가 불충분(unsupported)하여 확정 생성 생략',
    };
  }

  if (!phase4Answer.isGrounded || !hasOfficialEvidence) {
    return {
      useLocalLLM: false,
      useLLMQueryUnderstanding: false,
      reason: '공식 근거 부족 — 환각 방지를 위해 확인된 안내 유지',
    };
  }

  // Exact article number lookup -> Phase 4 is instantaneous and exact
  if (phase4Answer.hits[0]?.exactMatch) {
    return {
      useLocalLLM: false,
      useLLMQueryUnderstanding: false,
      reason: '정확한 조항 번호 직접 조회 — 원문 우선 처리',
    };
  }

  // Advanced AI mode: actively engages LLM Query Understanding + grounded multi-evidence synthesis
  if (mode === 'advanced-ai') {
    return {
      useLocalLLM: true,
      useLLMQueryUnderstanding: true,
      reason: '고급 AI 모드 — 로컬 LLM 질문 이해 + 다중 근거 통합 설명 + 3단계 검증 적용',
    };
  }

  // Natural AI ('local-ai'): Route complex, multi-condition, comparative, or contextual queries to Local LLM
  const isComplex =
    query.length >= 20 ||
    COMPLEX_QUERY_RE.test(query) ||
    phase4Answer.secondaryArticles.length >= 2 ||
    policy === 'COMPARE_SYSTEMS' ||
    policy === 'FOLLOW_UP_CONTEXT';

  if (isComplex) {
    return {
      useLocalLLM: true,
      useLLMQueryUnderstanding: false,
      reason: '자연스러운 AI 모드 — 복합·맥락형 질문 근거 기반 자연어 설명 적용',
    };
  }

  return {
    useLocalLLM: false,
    useLLMQueryUnderstanding: false,
    reason: '단순 명확한 규정 질의 — 질문 중심 고속 응답 유지',
  };
}
