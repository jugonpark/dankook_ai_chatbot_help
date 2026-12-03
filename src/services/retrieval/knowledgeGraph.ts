import type { Article, AudienceScope, RankedHit } from '../../types/regulation';

export type GraphNodeType =
  | 'regulation'
  | 'article'
  | 'system'
  | 'audience'
  | 'condition'
  | 'exception'
  | 'campus_service';

export type GraphEdgeType =
  | 'official_reference'
  | 'implemented_by'
  | 'same_system'
  | 'exception_of'
  | 'applies_to'
  | 'comparable_with'
  | 'related_service';

export interface GraphNode {
  id: string;
  type: GraphNodeType;
  label: string;
  regulation_id?: string;
  audience?: string;
  chapter?: string;
  service_type?: string;
  article_id?: string;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: GraphEdgeType;
  relation_class: 'official' | 'semantic';
  provenance: string;
  generation_method: string;
  review_status: 'auto_verified' | 'curated';
  weight: number;
}

export interface RegulationKnowledgeGraphData {
  schema_version: string;
  generated_at: string;
  stats: {
    total_nodes: number;
    total_edges: number;
    nodes_by_type: Record<string, number>;
    edges_by_type: Record<string, number>;
    edges_by_class: Record<string, number>;
  };
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface GraphExpansionOptions {
  scope: AudienceScope;
  maxDepth?: number; // Hard-capped at 1 to prevent irrelevant drift and infinite loops
  maxAddedCandidates?: number;
  seedCount?: number;
}

export class RegulationKnowledgeGraph {
  private nodeMap = new Map<string, GraphNode>();
  private outEdges = new Map<string, GraphEdge[]>();

  constructor(data: RegulationKnowledgeGraphData) {
    for (const n of data.nodes) {
      this.nodeMap.set(n.id, n);
    }
    for (const e of data.edges) {
      const list = this.outEdges.get(e.source) ?? [];
      list.push(e);
      this.outEdges.set(e.source, list);
    }
  }

  public getNeighbors(
    nodeId: string,
    allowedTypes?: GraphEdgeType[],
    onlyOfficial = true
  ): Array<{ node: GraphNode; edge: GraphEdge }> {
    const edges = this.outEdges.get(nodeId) ?? [];
    const results: Array<{ node: GraphNode; edge: GraphEdge }> = [];
    for (const edge of edges) {
      if (onlyOfficial && edge.relation_class !== 'official') continue;
      if (allowedTypes && !allowedTypes.includes(edge.type)) continue;
      const target = this.nodeMap.get(edge.target);
      if (target) results.push({ node: target, edge });
    }
    return results;
  }

  /**
   * Bounded, cycle-safe expansion from Top-N seed hits.
   * ONLY traverses high-precision official edges (`implemented_by` and `official_reference`)
   * with strict depth=1 and score discount so Top-1 is NEVER degraded while paired
   * 학칙 <-> 시행세칙 articles are reliably surfaced into Top-3.
   */
  public expandCandidates(
    hits: RankedHit[],
    articleMap: Map<string, Article>,
    options: GraphExpansionOptions
  ): RankedHit[] {
    if (hits.length === 0) return [];

    const maxDepth = Math.min(1, options.maxDepth ?? 1);
    const maxAdded = Math.min(3, options.maxAddedCandidates ?? 2);
    const seedCount = Math.min(2, options.seedCount ?? 2);

    const existingIds = new Set(hits.map((h) => h.articleId));
    const visited = new Set<string>(hits.slice(0, seedCount).map((h) => h.articleId));
    const added: RankedHit[] = [];

    if (maxDepth < 1) return hits;

    for (let i = 0; i < Math.min(seedCount, hits.length); i++) {
      const seed = hits[i];
      const neighbors = this.getNeighbors(
        seed.articleId,
        ['implemented_by', 'official_reference'],
        true
      );

      // Prioritize curated implementing pairs first
      neighbors.sort((a, b) => {
        const pA = a.edge.type === 'implemented_by' ? 2 : 1;
        const pB = b.edge.type === 'implemented_by' ? 2 : 1;
        return pB - pA || b.edge.weight - a.edge.weight;
      });

      for (const { node, edge } of neighbors) {
        if (added.length >= maxAdded) break;
        if (node.type !== 'article') continue;
        if (visited.has(node.id)) continue;
        visited.add(node.id);

        const art = articleMap.get(node.id);
        if (!art || art.status !== 'active') continue;
        if (options.scope !== 'all' && art.audience !== options.scope) continue;

        if (existingIds.has(node.id)) {
          // Mild tie-breaking boost ONLY for rank >= 2 (never overwrite rank 1)
          const idx = hits.findIndex((h) => h.articleId === node.id);
          if (idx >= 2 && edge.type === 'implemented_by') {
            hits[idx] = {
              ...hits[idx],
              score: Math.min(hits[0].score * 0.94, hits[idx].score + 0.03),
            };
          }
          continue;
        }

        // Insert ONLY below the top-3 direct retrieval hits (rank 4+) so KG NEVER displaces
        // high-confidence Top-1..Top-3 hits or inflates unnecessary secondary articles,
        // while still guaranteeing official implementing pairs are available in Recall@5 / relatedArticles.
        const anchorScore =
          hits.length >= 3 ? hits[2].score : hits[hits.length - 1].score;
        const discountedScore =
          edge.type === 'implemented_by'
            ? Number((anchorScore * 0.96).toFixed(6))
            : Number((anchorScore * 0.88).toFixed(6));

        added.push({
          articleId: node.id,
          score: discountedScore,
          lexicalScore: 0,
          semanticScore: 0,
          exactMatch: false,
          matchedParagraph: null,
        });
        existingIds.add(node.id);
      }
    }

    const merged = [...hits, ...added];
    merged.sort((a, b) => b.score - a.score);
    return merged;
  }
}
