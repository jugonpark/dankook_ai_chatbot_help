import type { DialogueState } from '../../types/conversation';
import type { StructuredAnswer } from '../../types/regulation';

export interface GroundedFactBlock {
  factId: string;
  articleId: string;
  regulationLabel: string;
  audience: 'undergraduate' | 'graduate';
  summaryOrExcerpt: string;
  conditions: string[];
  exceptions: string[];
  revisionDate: string;
}

export interface BuiltLLMContext {
  ok: boolean;
  reason?: string;
  facts: GroundedFactBlock[];
  userPrompt: string;
  estimatedTokens: number;
}

const MAX_CONTEXT_CHARS = 3200; // Safely fits inside 2048-4096 token window alongside system prompt & output

/**
 * Builds a compact, verified-fact-only prompt context from the retrieved StructuredAnswer.
 * Never passes all 4 regulations; refuses LLM generation if critical exceptions would be truncated.
 */
export function buildGroundedContext(
  query: string,
  answer: StructuredAnswer,
  state?: Partial<DialogueState>
): BuiltLLMContext {
  if (!answer.isGrounded || !answer.primaryArticle) {
    return {
      ok: false,
      reason: '검색된 공식 근거 조항이 없어 생성형 설명을 생략합니다.',
      facts: [],
      userPrompt: '',
      estimatedTokens: 0,
    };
  }

  const candidateArticles = [answer.primaryArticle, ...answer.secondaryArticles.slice(0, 1)].filter(
    (a) => a.status === 'active'
  );

  const facts: GroundedFactBlock[] = candidateArticles.map((art, idx) => ({
    factId: `FACT-${idx + 1}`,
    articleId: art.id,
    regulationLabel: `${art.regulation_name} (${art.regulation_id}) ${art.article_number}(${art.article_title})`,
    audience: art.audience,
    summaryOrExcerpt: art.summary || art.display_text.slice(0, 320),
    conditions: art.conditions.slice(0, 4),
    exceptions: art.exceptions.slice(0, 4),
    revisionDate: art.revision_date,
  }));

  const stateLine = state?.activeTopic
    ? `대화 상태: 주제=${state.activeTopic}, 대상=${answer.scope}, 턴=${state.turnCount ?? 1}`
    : `검색 범위: ${answer.scope}`;

  const factBlocksText = facts
    .map((f) =>
      [
        `[${f.factId}] ${f.regulationLabel} (대상: ${f.audience === 'undergraduate' ? '학부' : '대학원'}, 개정일: ${f.revisionDate})`,
        `- 핵심내용: ${f.summaryOrExcerpt}`,
        f.conditions.length > 0 ? `- 조건: ${f.conditions.join(' | ')}` : '',
        f.exceptions.length > 0 ? `- 예외: ${f.exceptions.join(' | ')}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    )
    .join('\n\n');

  const userPrompt = [
    `사용자 질문: ${query}`,
    stateLine,
    '',
    'VERIFIED_FACTS (아래 근거만 사용):',
    factBlocksText,
  ].join('\n');

  // If context exceeds safe budget and would risk truncating exceptions, skip LLM cleanly
  if (userPrompt.length > MAX_CONTEXT_CHARS) {
    return {
      ok: false,
      reason: '근거 컨텍스트가 토큰 예산을 초과하여 예외 누락 방지를 위해 기본 검수 답변을 사용합니다.',
      facts,
      userPrompt: '',
      estimatedTokens: Math.ceil(userPrompt.length / 2),
    };
  }

  return {
    ok: true,
    facts,
    userPrompt,
    estimatedTokens: Math.ceil(userPrompt.length / 2),
  };
}
