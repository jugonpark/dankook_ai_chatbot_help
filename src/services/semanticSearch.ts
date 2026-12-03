import type { AudienceScope, EmbeddingMetadata } from '../types/regulation';

export interface SemanticHit {
  articleId: string;
  score: number;
  matchedChunkId: string;
  matchedParagraph: number | null;
}

export class SemanticSearchEngine {
  private vectors: Float32Array;
  private meta: EmbeddingMetadata;

  constructor(vectors: Float32Array, meta: EmbeddingMetadata) {
    if (vectors.length !== meta.chunk_count * meta.dimensions) {
      throw new Error(
        `Embedding vector length mismatch: expected ${meta.chunk_count * meta.dimensions}, got ${vectors.length}`
      );
    }
    this.vectors = vectors;
    this.meta = meta;
  }

  /**
   * Computes Cosine Similarity (dot product since both query and stored vectors are L2-normalized)
   * and collapses paragraph sub-chunks to their parent article via max score.
   */
  public search(queryVector: Float32Array, scope: AudienceScope = 'all', topK = 15): SemanticHit[] {
    const dim = this.meta.dimensions;
    if (queryVector.length !== dim) {
      throw new Error(`Query vector dim mismatch: expected ${dim}, got ${queryVector.length}`);
    }

    const bestByArticle = new Map<string, SemanticHit>();

    for (let i = 0; i < this.meta.chunk_count; i++) {
      const chunk = this.meta.chunks[i];
      if (scope !== 'all' && chunk.audience !== scope) continue;

      const offset = i * dim;
      let dot = 0;
      for (let d = 0; d < dim; d++) {
        dot += queryVector[d] * this.vectors[offset + d];
      }

      const existing = bestByArticle.get(chunk.article_id);
      if (!existing || dot > existing.score) {
        bestByArticle.set(chunk.article_id, {
          articleId: chunk.article_id,
          score: dot,
          matchedChunkId: chunk.chunk_id,
          matchedParagraph: chunk.paragraph_number,
        });
      }
    }

    const hits = Array.from(bestByArticle.values());
    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, topK);
  }
}
