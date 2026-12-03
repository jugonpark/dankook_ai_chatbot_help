import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluateConfidence } from '../src/services/confidence';
import { fuseHybridResults } from '../src/services/hybridSearch';
import { LexicalSearchEngine } from '../src/services/lexicalSearch';
import { buildStructuredResponse, UNGROUNDED_MESSAGE } from '../src/services/responseBuilder';
import { SemanticSearchEngine } from '../src/services/semanticSearch';
import type { Article, EmbeddingMetadata, TableRecord } from '../src/types/regulation';

const KB_DIR = path.resolve(__dirname, '../public/knowledge');
const articles: Article[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'articles.json'), 'utf-8'));
const tables: TableRecord[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'tables.json'), 'utf-8'));
const embMeta: EmbeddingMetadata = JSON.parse(
  fs.readFileSync(path.join(KB_DIR, 'embedding_metadata.json'), 'utf-8')
);
const binBuf = fs.readFileSync(path.join(KB_DIR, 'embeddings.bin'));
const vectors = new Float32Array(
  binBuf.buffer,
  binBuf.byteOffset,
  binBuf.byteLength / Float32Array.BYTES_PER_ELEMENT
);

const articleMap = new Map(articles.map((a) => [a.id, a]));
const tableMap = new Map(tables.map((t) => [t.id, t]));
const lexical = new LexicalSearchEngine(articles);
const semantic = new SemanticSearchEngine(vectors, embMeta);

describe('LexicalSearchEngine', () => {
  it('finds exact article number with priority', () => {
    const hits = lexical.search('학칙 시행세칙 제7조의3', 'undergraduate', 5);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].articleId).toBe('DKU-2-1-2-ARTICLE-7-3');
    expect(hits[0].exactMatch).toBe(true);
  });

  it('strictly separates undergraduate and graduate scopes', () => {
    const gradHits = lexical.search('휴학 몇 학기', 'graduate', 10);
    expect(gradHits.length).toBeGreaterThan(0);
    for (const h of gradHits) {
      expect(articleMap.get(h.articleId)?.audience).toBe('graduate');
    }

    const undergradHits = lexical.search('휴학 몇 학기', 'undergraduate', 10);
    expect(undergradHits.length).toBeGreaterThan(0);
    for (const h of undergradHits) {
      expect(articleMap.get(h.articleId)?.audience).toBe('undergraduate');
    }
  });

  it('distinguishes 학점포기 from 재수강', () => {
    const waiverHits = lexical.search('성적이 좋지 않은 과목을 삭제할 수 있나요?', 'undergraduate', 3);
    expect(waiverHits[0].articleId).toBe('DKU-2-1-2-ARTICLE-7-3');

    const retakeHits = lexical.search('C+ 과목도 재수강할 수 있나요?', 'undergraduate', 3);
    expect(retakeHits[0].articleId).toBe('DKU-2-1-2-ARTICLE-7');
  });

  it('resolves colloquial queries via synonyms and expansion', () => {
    expect(lexical.search('졸업을 미루려면 어떻게 해야 하나요?', 'undergraduate', 3)[0].articleId).toBe(
      'DKU-2-1-2-ARTICLE-53-2'
    );
    expect(lexical.search('학고 몇 번 받으면 잘리나요?', 'undergraduate', 3)[0].articleId).toBe(
      'DKU-2-1-1-ARTICLE-26'
    );
  });
});

describe('SemanticSearchEngine & Hybrid RRF', () => {
  it('loads real binary embeddings and returns cosine similarity ~1.0 for identical chunk vector', () => {
    const idx = embMeta.chunks.findIndex((c) => c.article_id === 'DKU-2-1-2-ARTICLE-7');
    expect(idx).toBeGreaterThanOrEqual(0);
    const dim = embMeta.dimensions;
    const probe = vectors.slice(idx * dim, (idx + 1) * dim);
    const hits = semantic.search(probe, 'undergraduate', 5);
    expect(hits[0].articleId).toBe('DKU-2-1-2-ARTICLE-7');
    expect(hits[0].score).toBeGreaterThan(0.99);
  });

  it('fuses lexical and semantic rankings using RRF', () => {
    const lexHits = lexical.search('C+ 재수강', 'undergraduate', 5);
    const fused = fuseHybridResults(lexHits, [], { topK: 5 });
    expect(fused[0].articleId).toBe('DKU-2-1-2-ARTICLE-7');
    expect(evaluateConfidence(fused, 'lexical-only')).toBe('high');
  });
});

describe('ResponseBuilder', () => {
  it('returns safe ungrounded refusal when no relevant articles match', () => {
    const res = buildStructuredResponse({
      query: '기숙사 통금 시간이 몇 시인가요?',
      scope: 'undergraduate',
      mode: 'lexical-only',
      hits: [],
      latencyMs: 2,
      articleMap,
      tableMap,
    });
    expect(res.isGrounded).toBe(false);
    expect(res.coreAnswer).toBe(UNGROUNDED_MESSAGE);
    expect(res.primaryArticle).toBeNull();
  });

  it('returns grounded answer with conditions, exceptions, and related articles', () => {
    const lexHits = lexical.search('C+ 과목도 재수강할 수 있나요?', 'undergraduate', 5);
    const fused = fuseHybridResults(lexHits, [], { topK: 5 });
    const res = buildStructuredResponse({
      query: 'C+ 과목도 재수강할 수 있나요?',
      scope: 'undergraduate',
      mode: 'lexical-only',
      hits: fused,
      latencyMs: 3,
      articleMap,
      tableMap,
    });
    expect(res.isGrounded).toBe(true);
    expect(res.primaryArticle?.id).toBe('DKU-2-1-2-ARTICLE-7');
    expect(res.conditions.length).toBeGreaterThan(0);
    expect(res.exceptions.length).toBeGreaterThan(0);
    expect(res.revisionDate).toBe('2026-08-31');
    expect(res.officialSourceUrl).toBe('https://rule.dankook.ac.kr/');
  });
});
