import type { AIMode, LocalLLMStatus } from '../../types/localLLM';
import type { AudienceScope, StructuredAnswer } from '../../types/regulation';
import type { CampusOption, UserRole } from '../../types/life';
import type { ConversationEngine, RetrievalDelegate } from '../conversation/conversationEngine';
import { runPreRetrievalLLMQueryUnderstanding } from '../conversation/queryUnderstanding';
import { TOPIC_LABELS } from '../conversation/topicTracker';
import { validateLLMOutputRelevance } from './answerRelevanceValidator';
import { validateAnswerStyle } from './answerStyleValidator';
import { buildGroundedContext } from './contextBuilder';
import { selectEvidenceForAnswer } from './evidenceSelector';
import { validateGroundedOutput } from './evidenceValidator';
import { decideHybridRoute } from './hybridRouter';
import { parseGroundedExplanationOutput } from './outputSchemas';
import { GROUNDED_EXPLANATION_SYSTEM_PROMPT } from './promptTemplates';
import { buildResponsePlan } from './responsePlanner';

export type LLMGenerateFn = (params: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
  topP?: number;
}) => Promise<{ text: string; latencyMs: number }>;

/**
 * Phase 5.6 Unified Grounded Generation Pipeline:
 * 1. EvidenceSelector removes irrelevant secondary articles, unrelated life items, and duplicate follow-ups.
 * 2. HybridRouter decides whether Local LLM should enhance this turn.
 * 3. ResponsePlanner picks tight dynamic maxTokens/temperature/style directives.
 * 4. Local LLM generates JSON -> validated by Zod + 10-point EvidenceValidator + AnswerStyleValidator.
 * 5. On style/evidence violation, performs at most 1 targeted retry; if still invalid, falls back cleanly to Phase 4.
 */
export async function enhanceAnswerWithLocalLLM(params: {
  query: string;
  mode: AIMode;
  llmStatus: LocalLLMStatus;
  modelId: string | null;
  phase4Answer: StructuredAnswer;
  allArticleIds: Set<string>;
  recentUserQueries?: string[];
  recentHistory?: import('../../types/conversation').ConversationHistoryMessage[];
  generate: LLMGenerateFn;
}): Promise<StructuredAnswer> {
  const {
    query,
    mode,
    llmStatus,
    modelId,
    phase4Answer,
    allArticleIds,
    recentUserQueries = [],
    recentHistory = [],
    generate,
  } = params;

  // Step 1: Always apply EvidenceSelector first so citations, life items, and follow-ups are crisp
  const evidence = selectEvidenceForAnswer({
    answer: phase4Answer,
    activeTopic: phase4Answer.conversationMeta?.topic ?? null,
    recentUserQueries,
  });

  const prunedAnswer: StructuredAnswer = {
    ...phase4Answer,
    secondaryArticles: phase4Answer.primaryArticle ? evidence.selectedArticles.slice(1) : [],
    lifeItems:
      phase4Answer.primaryArticle === null && (phase4Answer.lifeItems?.length ?? 0) > 0
        ? phase4Answer.lifeItems
        : evidence.filteredLifeItems,
    suggestedQuestions: evidence.filteredFollowUps,
  };

  // Preserve pre-retrieval LLM query understanding metadata (already executed BEFORE retrieve(), max 1 call)
  const preUnderstanding = prunedAnswer.conversationMeta?.understanding;
  const usedLLMQueryUnderstanding = preUnderstanding?.source === 'local-llm';
  const preFallbackReason = preUnderstanding?.llmFallbackReason;

  // Step 2: Hybrid Routing (sufficiency-based; does NOT require primaryArticle)
  const route = decideHybridRoute({ mode, llmStatus, query, phase4Answer: prunedAnswer });
  if (!route.useLocalLLM) {
    return {
      ...prunedAnswer,
      localLLMMeta: {
        usedLocalLLM: false,
        modelId,
        mode,
        routingReason: route.reason,
        validationPassed: true,
        fallbackTriggered: Boolean(preFallbackReason),
        fallbackReason: preFallbackReason,
        usedLLMQueryUnderstanding,
      },
    };
  }

  // Step 3: Response Planning & Compact Context (includes EvidenceUnits: table rows, life items, notices)
  const plan = buildResponsePlan({
    query,
    intent: preUnderstanding?.intent ?? prunedAnswer.conversationMeta?.intent ?? 'explanation',
    policyAction: prunedAnswer.conversationMeta?.policyAction ?? 'SEARCH_RETRIEVAL',
    answer: prunedAnswer,
    selectedArticleCount: Math.max(
      evidence.selectedArticles.length,
      prunedAnswer.conversationMeta?.evidenceUnits?.length ?? 0
    ),
  });

  const ctx = buildGroundedContext(query, prunedAnswer, evidence.selectedArticles, plan, undefined, recentHistory);
  if (!ctx.ok) {
    return {
      ...prunedAnswer,
      localLLMMeta: {
        usedLocalLLM: false,
        modelId,
        mode,
        routingReason: ctx.reason ?? '컨텍스트 예산 초과',
        validationPassed: true,
        fallbackTriggered: true,
        fallbackReason: ctx.reason,
        usedLLMQueryUnderstanding,
      },
    };
  }

  const allowedFactIds = ctx.facts.flatMap((f) => [f.factId, f.articleId]);
  let lastFailReason = '';
  let totalLatencyMs = 0;

  const prevTopic = prunedAnswer.conversationMeta?.previousTopic;
  const previousTopicLabel = prevTopic ? TOPIC_LABELS[prevTopic] : null;

  // Step 4: Up to 2 attempts (1 initial + 1 limited retry on style/evidence/relevance violation)
  for (let attempt = 0; attempt < 2; attempt++) {
    const promptForAttempt =
      attempt === 0
        ? ctx.userPrompt
        : `${ctx.userPrompt}\n\n[수정 지시] 이전 출력이 다음 이유로 거절되었습니다: ${lastFailReason}. 내부 ID(FACT-1 등)와 역할 소개를 빼고, 사용자 질문에 직접 답하며 공식 규정명·수치·부등호·예외를 정확히 지켜 ${plan.maxChars}자 이내의 자연스러운 해요체 JSON으로 다시 작성하세요.`;

    try {
      const gen = await generate({
        systemPrompt: GROUNDED_EXPLANATION_SYSTEM_PROMPT,
        userPrompt: promptForAttempt,
        maxTokens: plan.maxTokens,
        temperature: plan.temperature,
        topP: plan.topP,
      });
      totalLatencyMs += gen.latencyMs;

      const parsed = parseGroundedExplanationOutput(gen.text);
      if (!parsed.ok) {
        lastFailReason = `JSON 스키마 오류(${parsed.error})`;
        continue;
      }

      const evidenceCheck = validateGroundedOutput({
        output: parsed.data,
        retrievedArticles: evidence.selectedArticles,
        allArticleIds,
        expectedScope: prunedAnswer.scope,
        allowedFactIds,
        extraGroundTruthTexts: ctx.facts.map(
          (f) =>
            `${f.regulationLabel} ${f.summaryOrExcerpt} ${f.conditions.join(' ')} ${f.exceptions.join(' ')}`
        ),
      });
      if (!evidenceCheck.passed) {
        lastFailReason = `근거 검증 실패(${evidenceCheck.violations.map((v) => v.rule).join(', ')})`;
        continue;
      }

      const styleCheck = validateAnswerStyle({
        output: parsed.data,
        selectedArticles: evidence.selectedArticles,
        maxChars: plan.maxChars,
      });
      if (!styleCheck.passed) {
        lastFailReason = `표현 품질 실패(${styleCheck.violations.map((v) => v.rule).join(', ')})`;
        continue;
      }

      const relevanceCheck = validateLLMOutputRelevance({
        query,
        output: parsed.data,
        understanding: prunedAnswer.conversationMeta?.understanding,
        providedArticles: evidence.selectedArticles,
        providedEvidenceTexts: (prunedAnswer.conversationMeta?.evidenceUnits ?? []).map((u) => u.text),
        previousTopicLabel,
        topicSwitched: prunedAnswer.conversationMeta?.topicSwitched ?? false,
      });
      if (!relevanceCheck.passed) {
        lastFailReason = `답변 적합성 검증 실패(${relevanceCheck.violations.map((v) => v.rule).join(', ')})`;
        continue;
      }

      // Passed ALL 3 validators (Evidence + Style + Relevance)!
      // Filter LLM follow-up suggestions: must be actual questions (not statements/template leaks) and non-duplicate
      const askedLower = [query, ...recentUserQueries].map((s) => s.replace(/\s+/g, '').toLowerCase());
      const QUESTION_LIKE_RE = /(?:\?$|나요|까요|인가요|되나요|하나요|있나요|있어|돼요|어때요|어떻게|무엇|얼마|몇|알려줘|알려주세요)/;
      const TEMPLATE_NOISE_RE = /(?:핵심\s*예외|없으면\s*null|다음에\s*도움될|증빙서류\s*발급$)/i;
      const cleanLlmFollowUps = parsed.data.followUpSuggestions.filter((s) => {
        const trimmedS = s.trim();
        if (trimmedS.length < 5 || !QUESTION_LIKE_RE.test(trimmedS) || TEMPLATE_NOISE_RE.test(trimmedS)) {
          return false;
        }
        const norm = trimmedS.replace(/\s+/g, '').toLowerCase();
        return !askedLower.some((a) => a.includes(norm) || norm.includes(a));
      });
      const mergedSuggestions = Array.from(
        new Set([...cleanLlmFollowUps, ...prunedAnswer.suggestedQuestions])
      ).slice(0, 3);

      return {
        ...prunedAnswer,
        suggestedQuestions: mergedSuggestions,
        localLLMMeta: {
          usedLocalLLM: true,
          modelId,
          mode,
          routingReason: `${route.reason} (${plan.planType})`,
          validationPassed: true,
          fallbackTriggered: false,
          latencyMs: totalLatencyMs,
          naturalExplanation: [parsed.data.naturalExplanation, parsed.data.cautionNote].filter(Boolean).join(' '),
          usedLLMQueryUnderstanding,
          relevanceValidated: true,
        },
      };
    } catch (err) {
      return {
        ...prunedAnswer,
        localLLMMeta: {
          usedLocalLLM: false,
          modelId,
          mode,
          routingReason: route.reason,
          validationPassed: false,
          fallbackTriggered: true,
          fallbackReason: `로컬 AI 실행 오류: ${err instanceof Error ? err.message : String(err)}`,
          latencyMs: totalLatencyMs || undefined,
        },
      };
    }
  }

  // Both attempts failed validation -> clean fallback to Question-Focused verified answer
  return {
    ...prunedAnswer,
    localLLMMeta: {
      usedLocalLLM: false,
      modelId,
      mode,
      routingReason: route.reason,
      validationPassed: false,
      fallbackTriggered: true,
      fallbackReason: preFallbackReason ? `${preFallbackReason}; ${lastFailReason}` : lastFailReason,
      latencyMs: totalLatencyMs || undefined,
      usedLLMQueryUnderstanding,
    },
  };
}

/**
 * Unified end-to-end turn orchestrator mirroring App.tsx:
 * 1) In 'advanced-ai' with ready LLM, runs Pre-Retrieval LLM Query Understanding ONCE before retrieve()
 * 2) Passes preUnderstanding into ConversationEngine.processTurn() -> retrieve()
 * 3) Runs enhanceAnswerWithLocalLLM() using selected EvidenceUnits (without re-running query understanding)
 */
export async function runConversationalTurnWithLLM(params: {
  engine: ConversationEngine;
  retrieve: RetrievalDelegate;
  conversationId: string;
  query: string;
  scope: AudienceScope;
  role?: UserRole;
  campus?: CampusOption;
  mode: AIMode;
  llmStatus: LocalLLMStatus;
  modelId: string | null;
  allArticleIds: Set<string>;
  recentUserQueries?: string[];
  generate: LLMGenerateFn;
}): Promise<StructuredAnswer> {
  const {
    engine,
    retrieve,
    conversationId,
    query,
    scope,
    role,
    campus,
    mode,
    llmStatus,
    modelId,
    allArticleIds,
    recentUserQueries = [],
    generate,
  } = params;

  const preUnderstanding =
    mode === 'advanced-ai'
      ? llmStatus === 'ready'
        ? await runPreRetrievalLLMQueryUnderstanding({
            query,
            recentHistory: recentUserQueries,
            generate,
          })
        : {
            usedLLM: false,
            fallbackReason: `고급 AI 모델 미준비(${llmStatus}) — 규칙 기반 질문 이해로 폴백`,
          }
      : undefined;

  const phase4Answer = await engine.processTurn(
    { conversationId, query, scope, role, campus, preUnderstanding },
    retrieve
  );

  return enhanceAnswerWithLocalLLM({
    query,
    mode,
    llmStatus,
    modelId,
    phase4Answer,
    allArticleIds,
    recentUserQueries,
    generate,
  });
}
