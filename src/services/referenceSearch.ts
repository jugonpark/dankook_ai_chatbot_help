import type { Article, AudienceScope, ReferenceType } from '../types/regulation';

export interface ExpandedReference {
  article: Article;
  type: ReferenceType;
  basis: string;
}

const TYPE_PRIORITY: Record<ReferenceType, number> = {
  direct_reference: 0,
  regulation_pair: 1,
  same_topic: 2,
};

/**
 * Expands primary & secondary matched articles with related articles,
 * prioritizing explicit official text citations (direct_reference) over thematic links.
 */
export function expandRelatedArticles(
  seedArticleIds: string[],
  articleMap: Map<string, Article>,
  scope: AudienceScope,
  maxItems = 5
): ExpandedReference[] {
  const seen = new Set<string>(seedArticleIds);
  const candidates: ExpandedReference[] = [];

  for (const seedId of seedArticleIds) {
    const art = articleMap.get(seedId);
    if (!art) continue;
    for (const rel of art.related_articles) {
      if (seen.has(rel.target_id)) continue;
      const target = articleMap.get(rel.target_id);
      if (!target || target.status !== 'active') continue;
      if (scope !== 'all' && target.audience !== scope) continue;
      seen.add(rel.target_id);
      candidates.push({
        article: target,
        type: rel.type,
        basis: rel.basis,
      });
    }
  }

  candidates.sort((a, b) => TYPE_PRIORITY[a.type] - TYPE_PRIORITY[b.type]);
  return candidates.slice(0, maxItems);
}
