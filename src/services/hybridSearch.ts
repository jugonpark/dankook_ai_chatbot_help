import type { RankedHit } from '../types/regulation';
import type { LexicalHit } from './lexicalSearch';
import type { SemanticHit } from './semanticSearch';

export interface HybridFusionOptions {
  k?: number;
  lexicalWeight?: number;
  semanticWeight?: number;
  topK?: number;
}

/**
 * Reciprocal Rank Fusion (RRF): combines lexical and semantic rankings
 * without naively adding incompatible raw score scales.
 * Exact article-number/regulation matches receive an explicit priority boost.
 */
export function fuseHybridResults(
  lexicalHits: LexicalHit[],
  semanticHits: SemanticHit[],
  options: HybridFusionOptions = {}
): RankedHit[] {
  const k = options.k ?? 60;
  const lexWeight = options.lexicalWeight ?? 1.0;
  const semWeight = options.semanticWeight ?? 1.15;
  const topK = options.topK ?? 10;

  const merged = new Map<string, RankedHit>();

  lexicalHits.forEach((hit, idx) => {
    const rank = idx + 1;
    const rrf = lexWeight / (k + rank);
    const exactBonus = hit.exactMatch ? 0.08 : 0;
    merged.set(hit.articleId, {
      articleId: hit.articleId,
      score: rrf + exactBonus,
      lexicalScore: hit.score,
      semanticScore: 0,
      exactMatch: hit.exactMatch,
      matchedParagraph: null,
    });
  });

  semanticHits.forEach((hit, idx) => {
    const rank = idx + 1;
    const rrf = semWeight / (k + rank);
    const existing = merged.get(hit.articleId);
    if (existing) {
      existing.score += rrf;
      existing.semanticScore = hit.score;
      existing.matchedParagraph = hit.matchedParagraph;
    } else {
      merged.set(hit.articleId, {
        articleId: hit.articleId,
        score: rrf,
        lexicalScore: 0,
        semanticScore: hit.score,
        exactMatch: false,
        matchedParagraph: hit.matchedParagraph,
      });
    }
  });

  const results = Array.from(merged.values());
  results.sort((a, b) => b.score - a.score);
  return results.slice(0, topK);
}
