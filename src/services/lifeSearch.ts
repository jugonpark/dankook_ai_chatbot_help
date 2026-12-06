import type { CampusOption, LifeEmbeddingMetadata, LifeItem, LifeSearchHit, UserRole } from '../types/life';
import { charNgrams, tokenize } from './lexicalSearch';

interface LifeDocEntry {
  item: LifeItem;
  tf: Map<string, number>;
  docLen: number;
  ngrams: Set<string>;
}

const LIFE_STOPWORDS = new Set([
  '어떻게', '되나요', '하나요', '인가요', '있나요', '알려줘', '알려주세요',
  '무엇인가요', '언제', '방법', '안내', '관련', '어디서',
]);

export class LifeSearchEngine {
  private docs: LifeDocEntry[] = [];
  private df = new Map<string, number>();
  private avgDocLen = 1;
  private itemById = new Map<string, LifeItem>();
  private vectors: Float32Array | null = null;
  private embMeta: LifeEmbeddingMetadata | null = null;

  constructor(
    items: LifeItem[],
    vectors: Float32Array | null = null,
    embMeta: LifeEmbeddingMetadata | null = null
  ) {
    let totalLen = 0;
    for (const item of items) {
      this.itemById.set(item.id, item);
      const weighted = [
        item.title,
        item.title,
        item.title,
        item.keywords.join(' '),
        item.keywords.join(' '),
        item.synonyms.join(' '),
        item.synonyms.join(' '),
        item.summary,
        item.department,
        item.conditions.join(' '),
      ].join(' ');
      const tokens = tokenize(weighted);
      const tf = new Map<string, number>();
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      totalLen += tokens.length;

      this.docs.push({
        item,
        tf,
        docLen: tokens.length,
        ngrams: charNgrams(
          `${item.title} ${item.keywords.join(' ')} ${item.synonyms.join(' ')} ${item.summary}`,
          2
        ),
      });
    }
    this.avgDocLen = this.docs.length > 0 ? totalLen / this.docs.length : 1;

    if (
      vectors &&
      embMeta &&
      vectors.length === embMeta.item_count * embMeta.dimensions
    ) {
      this.vectors = vectors;
      this.embMeta = embMeta;
    }
  }

  public search(
    query: string,
    queryVector: Float32Array | null = null,
    options: { role?: UserRole; campus?: CampusOption; topK?: number } = {}
  ): LifeSearchHit[] {
    const trimmed = query.trim();
    if (!trimmed || this.docs.length === 0) return [];

    const topK = options.topK ?? 4;
    const terms = Array.from(new Set(tokenize(trimmed).filter((t) => !LIFE_STOPWORDS.has(t))));
    const qNgrams = charNgrams(trimmed, 2);
    const N = this.docs.length;
    const current = (item: LifeItem) => item.review_status === 'verified' &&
      (!item.expires_at || Date.now() <= Date.parse(`${item.expires_at}T23:59:59+09:00`));

    // 1. Lexical ranking
    const lexScores = new Map<string, number>();
    for (const doc of this.docs) {
      if (!current(doc.item)) continue;
      if (
        options.campus &&
        options.campus !== 'both' &&
        doc.item.campus !== 'both' &&
        doc.item.campus !== options.campus
      ) {
        continue;
      }

      let bm25 = 0;
      for (const term of terms) {
        const tf = doc.tf.get(term) ?? 0;
        if (!tf) continue;
        const dfVal = this.df.get(term) ?? 0;
        const idf = Math.log(1 + (N - dfVal + 0.5) / (dfVal + 0.5));
        const denom = tf + 1.5 * (1 - 0.75 + 0.75 * (doc.docLen / this.avgDocLen));
        bm25 += idf * ((tf * 2.5) / denom);
      }

      let ngramOverlap = 0;
      if (qNgrams.size > 0) {
        let common = 0;
        for (const g of qNgrams) if (doc.ngrams.has(g)) common++;
        ngramOverlap = common / qNgrams.size;
      }

      const roleBonus = options.role && doc.item.audience.includes(options.role) ? 0.3 : 0;
      const score = bm25 + ngramOverlap * 4.0 + roleBonus;
      if (score > 1.2) {
        lexScores.set(doc.item.id, score);
      }
    }

    const lexRanked = Array.from(lexScores.entries()).sort((a, b) => b[1] - a[1]);

    // 2. Semantic ranking (when queryVector & life_embeddings.bin are available)
    const semScores = new Map<string, number>();
    if (queryVector && this.vectors && this.embMeta && queryVector.length === this.embMeta.dimensions) {
      const dim = this.embMeta.dimensions;
      for (let i = 0; i < this.embMeta.item_count; i++) {
        const id = this.embMeta.item_ids[i];
        const item = this.itemById.get(id);
        if (!item) continue;
        if (!current(item)) continue;
        if (
          options.campus &&
          options.campus !== 'both' &&
          item.campus !== 'both' &&
          item.campus !== options.campus
        ) {
          continue;
        }
        const off = i * dim;
        let dot = 0;
        for (let d = 0; d < dim; d++) dot += queryVector[d] * this.vectors[off + d];
        if (dot >= 0.825) {
          semScores.set(id, dot);
        }
      }
    }
    const semRanked = Array.from(semScores.entries()).sort((a, b) => b[1] - a[1]);

    // 3. RRF Fusion + grounded quality gate
    const k = 60;
    const merged = new Map<string, LifeSearchHit>();

    lexRanked.forEach(([id, lScore], idx) => {
      const item = this.itemById.get(id);
      if (!item) return;
      merged.set(id, {
        item,
        score: 1.0 / (k + idx + 1),
        lexicalScore: lScore,
        semanticScore: semScores.get(id) ?? 0,
      });
    });

    semRanked.forEach(([id, sScore], idx) => {
      const item = this.itemById.get(id);
      if (!item) return;
      const rrf = 1.1 / (k + idx + 1);
      const prev = merged.get(id);
      if (prev) {
        prev.score += rrf;
        prev.semanticScore = sScore;
      } else {
        merged.set(id, {
          item,
          score: rrf,
          lexicalScore: lexScores.get(id) ?? 0,
          semanticScore: sScore,
        });
      }
    });

    // Filter out weak accidental matches
    const filtered = Array.from(merged.values()).filter((h) => {
      if (queryVector && this.vectors) {
        return h.lexicalScore >= 3.2 || (h.lexicalScore >= 1.8 && h.semanticScore >= 0.855) || h.semanticScore >= 0.875;
      }
      return h.lexicalScore >= 3.2;
    });

    filtered.sort((a, b) => b.score - a.score);
    return filtered.slice(0, topK);
  }
}
