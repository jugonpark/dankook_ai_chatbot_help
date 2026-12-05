import type { ConversationIntent, ConversationTopic } from '../../types/conversation';
import type { Article, AudienceScope, RankedHit } from '../../types/regulation';
import { inferTopicFromArticle } from '../conversation/topicTracker';
import { normalizeText, tokenize } from '../lexicalSearch';

export interface RerankContext {
  query: string;
  scope: AudienceScope;
  intent?: ConversationIntent;
  activeTopic?: ConversationTopic | null;
  topK?: number;
}

export interface RerankBreakdown {
  baseRank: number;
  titleCoverage: number;
  semanticNorm: number;
  bm25Norm: number;
  exceptionSignal: number;
  topicSignal: number;
  keywordDensity: number;
}

export interface RerankedHit extends RankedHit {
  rerankScore: number;
  rerankBreakdown?: RerankBreakdown;
}

const STOP_TOKENS = new Set([
  '어떻게', '되나요', '하나요', '인가요', '있나요', '알려줘', '알려주세요', '무엇인가요',
  '얼마나', '얼마예요', '몇', '때', '수', '것', '거', '좀', '더', '안', '못', '할', '하면',
  '경우', '기준', '방법', '내용', '관련', '대한', '대해', '학교', '단국대', '단국대학교',
  '학부', '대학원', '학생', '가능', '가능한가요', '있어요', '없나요', '받나요', '내야',
]);

// Exception-sensitive entity cues where an article's explicit exception text is decisive
const EXCEPTION_ENTITY_PATTERNS: Array<[RegExp, RegExp]> = [
  [/해병대|군사학과/, /해병대|군사학과/],
  [/의대|의과|치대|치과|약대|약학/, /의과|치과|약학/],
  [/간호학과|간호대/, /간호/],
  [/건축학/, /건축학/],
  [/언어병리/, /언어병리/],
  [/졸업유예|학사학위취득유예/, /취득유예|유예/],
  [/외국\s*대학|타\s*대학|학점교류/, /외국|국내.*타\s*대학|학점교류/],
  [/부정행위/, /부정행위|부정/],
  [/부모|특수관계/, /특수관계|자녀|친인척/],
  [/온라인|원격/, /원격|온라인|출결/],
];

const SINGLE_CHAR_KEEP = new Set(['f', 'p', 'a', 'b', 'c', 'd']);

function extractContentTokens(query: string): string[] {
  const raw = tokenize(query);
  const unique = new Set<string>();
  for (const t of raw) {
    if ((t.length >= 2 || SINGLE_CHAR_KEEP.has(t)) && !STOP_TOKENS.has(t)) {
      unique.add(t);
    }
  }
  return Array.from(unique);
}

/**
 * Context-aware reranker over Top-K candidates.
 * Uses normalized [0, 1] signals so BM25, cosine similarity, title alignment,
 * topic alignment, and exception matching combine safely without scale distortion.
 * Exact article-number/regulation matches are strictly protected from demotion.
 */
export function rerankCandidates(
  candidates: RankedHit[],
  articleMap: Map<string, Article>,
  ctx: RerankContext
): RerankedHit[] {
  if (candidates.length === 0) return [];

  const topK = ctx.topK ?? candidates.length;
  const queryTokens = extractContentTokens(ctx.query);
  const queryCompact = normalizeText(ctx.query).replace(/\s+/g, '');

  const maxLex = Math.max(1e-6, ...candidates.map((c) => c.lexicalScore));
  const hasSemantic = candidates.some((c) => c.semanticScore > 0);
  const maxSem = hasSemantic ? Math.max(...candidates.map((c) => c.semanticScore)) : 0;
  const minSem = hasSemantic
    ? Math.min(...candidates.filter((c) => c.semanticScore > 0).map((c) => c.semanticScore))
    : 0;
  const semRange = Math.max(0.03, maxSem - minSem);

  const reranked: RerankedHit[] = candidates.map((hit, idx) => {
    const article = articleMap.get(hit.articleId);
    if (!article) {
      return { ...hit, rerankScore: hit.score };
    }

    // 1. Base rank signal from Hybrid / Multi-Query (0..1)
    const baseRank = 1 / (1 + 0.28 * idx);

    // 2. Normalized BM25 and Semantic signals (0..1)
    const bm25Norm = hit.lexicalScore > 0 ? Math.min(1, hit.lexicalScore / maxLex) : 0;
    const semanticNorm =
      hasSemantic && hit.semanticScore > 0
        ? Math.max(0, Math.min(1, (hit.semanticScore - minSem) / semRange))
        : 0;

    // 3. Title relevance: token overlap + compact substring containment
    const titleNorm = normalizeText(article.article_title);
    const titleCompact = titleNorm.replace(/\s+/g, '');
    let titleMatches = 0;
    for (const tok of queryTokens) {
      if (titleCompact.includes(tok)) {
        titleMatches++;
      }
    }
    const titleTokenRatio =
      queryTokens.length > 0 ? Math.min(1, titleMatches / Math.min(queryTokens.length, 3)) : 0;
    const titleExactContained =
      titleCompact.length >= 2 && queryCompact.includes(titleCompact) ? 1 : 0;
    const titleCoverage = Math.min(1, titleTokenRatio * 0.65 + titleExactContained * 0.55);

    // 4. Key term density in summary + conditions + keywords
    const bodyForKeywords = normalizeText(
      `${article.article_title} ${article.keywords.join(' ')} ${article.summary} ${article.conditions.join(' ')}`
    ).replace(/\s+/g, '');
    let bodyMatches = 0;
    for (const tok of queryTokens) {
      if (bodyForKeywords.includes(tok)) bodyMatches++;
    }
    const keywordDensity =
      queryTokens.length > 0 ? bodyMatches / queryTokens.length : 0;

    // 5. Exception entity alignment (decisive when student mentions specific exception target)
    let exceptionSignal = 0;
    const fullTextAndExc = `${article.article_title} ${article.exceptions.join(' ')} ${article.original_text}`;
    for (const [qPat, aPat] of EXCEPTION_ENTITY_PATTERNS) {
      if (qPat.test(ctx.query)) {
        if (aPat.test(fullTextAndExc)) {
          exceptionSignal = 1;
        }
        break;
      }
    }

    // 6. Topic alignment
    let topicSignal = 0;
    if (ctx.activeTopic) {
      const artTopic = inferTopicFromArticle(article);
      if (artTopic && artTopic === ctx.activeTopic) {
        topicSignal = 1;
      }
    }

    // 7. Intent, qualifier-title mismatch & scope adjustments
    let intentBonus = 0;
    if (ctx.intent === 'exception' && article.exceptions.length > 0) intentBonus += 0.04;
    if (ctx.intent === 'quantity' && article.conditions.length > 0) intentBonus += 0.03;

    // Prevent specialized-qualifier titles (e.g. "유고결석자") from overriding base articles (e.g. "시험자격·평가")
    // purely via substring overlap ("결석") when the user did not ask about that qualifier.
    let titleMismatchPenalty = 0;
    if (
      ctx.activeTopic === 'attendance' &&
      /유고결석|출석인정/.test(titleCompact) &&
      !/유고|공결|출석\s*인정|병결|아파|병원|진단서|영수증/.test(ctx.query)
    ) {
      titleMismatchPenalty = -0.22;
    } else if (
      ctx.activeTopic === 'graduation' &&
      /유예|조기/.test(titleCompact) &&
      !/유예|미루|연기|조기|조졸|빨리/.test(ctx.query)
    ) {
      titleMismatchPenalty = -0.18;
    } else if (
      ctx.activeTopic === 'retake' &&
      /학기재수강/.test(titleCompact) &&
      !/학기\s*재수강|통째로/.test(ctx.query)
    ) {
      titleMismatchPenalty = -0.18;
    }

    const audiencePenalty =
      ctx.scope !== 'all' && article.audience !== ctx.scope ? -0.35 : 0;

    // Combine normalized signals cleanly
    const combined =
      (hasSemantic ? 0.34 : 0.42) * baseRank +
      (hasSemantic ? 0.16 : 0.0) * semanticNorm +
      0.14 * bm25Norm +
      0.24 * titleCoverage +
      0.10 * keywordDensity +
      0.12 * exceptionSignal +
      0.08 * topicSignal +
      intentBonus +
      titleMismatchPenalty +
      audiencePenalty;

    // Protect exact article-number / regulation-code hits from ever being demoted
    const exactProtection = hit.exactMatch ? 2.0 : 0;
    const rerankScore = Number((combined + exactProtection).toFixed(6));

    return {
      ...hit,
      score: rerankScore,
      rerankScore,
      rerankBreakdown: {
        baseRank: Number(baseRank.toFixed(3)),
        titleCoverage: Number(titleCoverage.toFixed(3)),
        semanticNorm: Number(semanticNorm.toFixed(3)),
        bm25Norm: Number(bm25Norm.toFixed(3)),
        exceptionSignal,
        topicSignal,
        keywordDensity: Number(keywordDensity.toFixed(3)),
      },
    };
  });

  reranked.sort((a, b) => b.rerankScore - a.rerankScore);
  return reranked.slice(0, topK);
}
