import type { DialogueState } from '../../types/conversation';
import type { Article, StructuredAnswer } from '../../types/regulation';
import type { ResponsePlan } from './responsePlanner';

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

const MAX_CONTEXT_CHARS = 2800;

/**
 * Builds a compact, verified-fact-only prompt context from the EvidenceSelector's
 * filtered articles (never unrelated search hits) + ResponsePlan length directive.
 */
export function buildGroundedContext(
  query: string,
  answer: StructuredAnswer,
  selectedArticles?: Article[],
  plan?: ResponsePlan,
  state?: Partial<DialogueState>
): BuiltLLMContext {
  const articles =
    selectedArticles && selectedArticles.length > 0
      ? selectedArticles.filter((a) => a.status === 'active')
      : [
          ...(answer.primaryArticle ? [answer.primaryArticle] : []),
          ...answer.secondaryArticles.slice(0, 1),
        ].filter((a) => a.status === 'active');

  if (!answer.isGrounded || articles.length === 0) {
    return {
      ok: false,
      reason: '선별된 공식 근거 조항이 없어 생성형 설명을 생략합니다.',
      facts: [],
      userPrompt: '',
      estimatedTokens: 0,
    };
  }

  const facts: GroundedFactBlock[] = articles.map((art, idx) => ({
    factId: `FACT-${idx + 1}`,
    articleId: art.id,
    regulationLabel: `${art.regulation_name} ${art.article_number}(${art.article_title})`,
    audience: art.audience,
    summaryOrExcerpt: art.summary || art.display_text.slice(0, 300),
    conditions: art.conditions.slice(0, 4),
    exceptions: art.exceptions.slice(0, 4),
    revisionDate: art.revision_date,
  }));

  const factBlocksText = facts
    .map((f) =>
      [
        `[${f.factId}] 공식명칭: ${f.regulationLabel} (대상: ${f.audience === 'undergraduate' ? '학부' : '대학원'}, 개정일: ${f.revisionDate})`,
        `- 내용: ${f.summaryOrExcerpt}`,
        f.conditions.length > 0 ? `- 조건: ${f.conditions.join(' / ')}` : '',
        f.exceptions.length > 0 ? `- 예외: ${f.exceptions.join(' / ')}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    )
    .join('\n\n');

  const lines = [
    `질문: ${query}`,
    state?.activeTopic ? `현재 주제: ${state.activeTopic}` : '',
    plan ? `답변 지침: ${plan.lengthDirective} (본문에 FACT-1 같은 ID를 절대 쓰지 마세요.)` : '',
    '',
    '공식 근거:',
    factBlocksText,
  ].filter(Boolean);

  const userPrompt = lines.join('\n');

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
