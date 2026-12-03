/**
 * Phase 9b: Real Search Performance Benchmark on 60 independent student queries.
 *
 * Compares:
 * 1. Lexical-only (BM25 + Korean char 2-gram + exact article match + slang expansion)
 * 2. Semantic-only (Xenova/multilingual-e5-small q8 ONNX + Cosine Similarity)
 * 3. Hybrid (Reciprocal Rank Fusion + exact match priority)
 *
 * Metrics:
 * - Top-1 Accuracy, Top-3 Accuracy, Recall@3, MRR
 * - Multi-article query recall
 * - Mean & P95 search latency (ms)
 * - Ungrounded refusal accuracy (True Negative Rate on out-of-scope queries)
 *
 * Saves unmodified results to data/reports/search_evaluation_report.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { pipeline } from '@huggingface/transformers';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const KB_DIR = path.join(ROOT, 'public', 'knowledge');
const EVAL_PATH = path.join(ROOT, 'data', 'evaluation', 'test_queries.json');
const REPORT_PATH = path.join(ROOT, 'data', 'reports', 'search_evaluation_report.json');

// Mirror of src/services/lexicalSearch.ts
const QUERY_EXPANSIONS = [
  [/학고/, ['학사경고']],
  [/씨플|c\+|C\+/i, ['C+', '동일과목', '재수강']],
  [/다시\s*듣|재이수/, ['재수강', '동일과목']],
  [/성적[을를이가]?\s*(?:지우|삭제)|과목[을를이가]?\s*(?:지우|삭제)|학점[을를이가]?\s*(?:지우|삭제)/, ['학점포기']],
  [/졸업[을를이가]?\s*(?:미루|연기|유예)|졸업유예/, ['학사학위취득', '유예']],
  [/공결|병결|아파서\s*(?:결석|수업|빠)/, ['유고결석', '출석인정']],
  [/(?<!공결.*)(?:결석|안\s*나가|f\s*받|과락|출석\s*미달)/i, ['결석', '출석', '시험자격', '과락']],
  [/잘리|짤리|퇴학|제적/, ['제적', '학사경고']],
  [/학과[을를]?\s*옮|과[을를]?\s*바꾸|전과/, ['전부(과)', '전과']],
  [/복전|복수\s*전공/, ['다전공', '복수전공']],
  [/부전|부\s*전공/, ['다전공', '부전공']],
  [/한\s*학기[에]?\s*최대\s*몇\s*학점|최대\s*몇\s*학점|몇\s*학점까지\s*수강|학기당\s*(?:최대|수강)/, ['학기당', '수강학점', '취득학점']],
  [/석사.*(?:몇\s*학점|이수|취득)|박사.*(?:몇\s*학점|이수|취득)|통합과정.*(?:몇\s*학점|이수|취득)/, ['취득학점', '연구지도학점', '석사학위과정', '박사학위과정']],
  [/군\s*휴학|군대\s*휴학/, ['입대휴학', '휴학기간']],
  [/빨리\s*졸업|조졸/, ['조기졸업']],
  [/등록금|학비/, ['등록금', '수업연한']],
];
const QUERY_STOPWORDS = new Set([
  '어떻게', '되나요', '하나요', '인가요', '있나요', '알려줘', '알려주세요', '보여줘',
  '무엇인가요', '언제', '얼마인가요', '경우', '기준', '방법', '내용', '관련', '대한',
]);
const ARTICLE_NUM_RE = /(?:(대학원\s*학칙\s*시행세칙|대학원\s*학칙|학칙\s*시행세칙|시행세칙|학칙)\s*)?제?\s*(\d+)\s*조(?:\s*의\s*(\d+))?/;
const REG_CODE_RE = /\b(2-1-[1-4])\b/;

const normalizeText = (s) =>
  s
    .toLowerCase()
    .replace(/[·․ㆍ･]/g, ' ')
    .replace(/[^\p{L}\p{N}+()\- ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const tokenize = (text) => {
  const norm = normalizeText(text);
  if (!norm) return [];
  const out = [];
  for (const w of norm.split(/\s+/)) {
    if (!w) continue;
    out.push(w);
    const stripped = w.replace(
      /(은|는|이|가|을|를|의|에|에서|으로|로|와|과|도|만|까지|부터|이나|나|하면|하나요|인가요|되나요|있나요|할까요|받나요|어야|해야)$/,
      ''
    );
    if (stripped.length >= 2 && stripped !== w) out.push(stripped);
  }
  return out;
};

const charNgrams = (text, n = 2) => {
  const compact = normalizeText(text).replace(/\s+/g, '');
  const g = new Set();
  if (compact.length < n) {
    if (compact) g.add(compact);
    return g;
  }
  for (let i = 0; i <= compact.length - n; i++) g.add(compact.slice(i, i + n));
  return g;
};

const expandQueryTokens = (query) => {
  const base = tokenize(query);
  const extra = [];
  for (const [pat, adds] of QUERY_EXPANSIONS) {
    if (pat.test(query)) {
      for (const t of adds) extra.push(...tokenize(t));
    }
  }
  return [...base, ...extra];
};

function buildLexicalIndex(articles) {
  const active = articles.filter((a) => a.status === 'active');
  const docs = [];
  const df = new Map();
  let totalLen = 0;

  for (const a of active) {
    const weighted = [
      a.regulation_name,
      a.chapter,
      a.article_number,
      a.article_title,
      a.article_title,
      a.article_title,
      a.keywords.join(' '),
      a.keywords.join(' '),
      a.synonyms.join(' '),
      a.synonyms.join(' '),
      a.summary,
      a.display_text,
    ].join(' ');
    const tokens = tokenize(weighted);
    const tf = new Map();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    totalLen += tokens.length;
    docs.push({
      articleId: a.id,
      regulationId: a.regulation_id,
      regulationName: a.regulation_name,
      audience: a.audience,
      articleNumberCompact: a.article_number.replace(/\s+/g, ''),
      tf,
      docLen: tokens.length,
      ngrams: charNgrams(
        `${a.regulation_name} ${a.chapter} ${a.article_title} ${a.keywords.join(' ')} ${a.synonyms.join(' ')} ${a.summary}`,
        2
      ),
    });
  }
  const avgDocLen = totalLen / Math.max(1, docs.length);

  return function searchLexical(query, scope, topK = 20) {
    const trimmed = query.trim();
    const terms = Array.from(new Set(expandQueryTokens(trimmed).filter((t) => !QUERY_STOPWORDS.has(t))));
    const qNgrams = charNgrams(trimmed, 2);
    const artMatch = trimmed.match(ARTICLE_NUM_RE);
    const regCodeMatch = trimmed.match(REG_CODE_RE);
    const targetRegPrefix = artMatch?.[1] ? artMatch[1].replace(/\s+/g, '') : null;
    const targetArtCompact = artMatch
      ? artMatch[3]
        ? `제${artMatch[2]}조의${artMatch[3]}`
        : `제${artMatch[2]}조`
      : null;
    const targetRegCode = regCodeMatch ? regCodeMatch[1] : null;
    const N = docs.length;
    const hits = [];

    for (const d of docs) {
      if (scope !== 'all' && d.audience !== scope) continue;
      let bm25 = 0;
      for (const term of terms) {
        const tf = d.tf.get(term) ?? 0;
        if (!tf) continue;
        const dfVal = df.get(term) ?? 0;
        const idf = Math.log(1 + (N - dfVal + 0.5) / (dfVal + 0.5));
        const denom = tf + 1.5 * (1 - 0.75 + 0.75 * (d.docLen / avgDocLen));
        bm25 += idf * ((tf * 2.5) / denom);
      }
      let ng = 0;
      if (qNgrams.size > 0) {
        let c = 0;
        for (const g of qNgrams) if (d.ngrams.has(g)) c++;
        ng = c / qNgrams.size;
      }
      let exactMatch = false;
      let exactBoost = 0;
      if (targetArtCompact && d.articleNumberCompact === targetArtCompact) {
        const regCompact = d.regulationName.replace(/\s+/g, '');
        const prefixMatchesExactReg =
          targetRegPrefix !== null &&
          (regCompact === targetRegPrefix ||
            (targetRegPrefix === '시행세칙' && regCompact.endsWith('시행세칙')) ||
            (targetRegPrefix === '세칙' && regCompact.endsWith('시행세칙')));
        if (!targetRegPrefix && !targetRegCode) {
          exactMatch = true;
          exactBoost = 15;
        } else if ((targetRegCode && d.regulationId === targetRegCode) || prefixMatchesExactReg) {
          exactMatch = true;
          exactBoost = 28;
        } else {
          exactBoost = 2;
        }
      }
      const score = bm25 + ng * 4.5 + exactBoost;
      if (score > 0.25) hits.push({ articleId: d.articleId, score, exactMatch });
    }
    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, topK);
  };
}

function searchSemantic(qVec, vectors, meta, scope, topK = 20) {
  const dim = meta.dimensions;
  const best = new Map();
  for (let i = 0; i < meta.chunk_count; i++) {
    const ch = meta.chunks[i];
    if (scope !== 'all' && ch.audience !== scope) continue;
    const off = i * dim;
    let dot = 0;
    for (let d = 0; d < dim; d++) dot += qVec[d] * vectors[off + d];
    const prev = best.get(ch.article_id);
    if (!prev || dot > prev.score) best.set(ch.article_id, { articleId: ch.article_id, score: dot });
  }
  return Array.from(best.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

function fuseRRF(lexHits, semHits, topK = 10) {
  const k = 60;
  const map = new Map();
  lexHits.forEach((h, i) => {
    map.set(h.articleId, {
      articleId: h.articleId,
      score: 1.0 / (k + i + 1) + (h.exactMatch ? 0.08 : 0),
      lexicalScore: h.score,
      semanticScore: 0,
      exactMatch: h.exactMatch,
    });
  });
  semHits.forEach((h, i) => {
    const rrf = 1.15 / (k + i + 1);
    const prev = map.get(h.articleId);
    if (prev) {
      prev.score += rrf;
      prev.semanticScore = h.score;
    } else {
      map.set(h.articleId, {
        articleId: h.articleId,
        score: rrf,
        lexicalScore: 0,
        semanticScore: h.score,
        exactMatch: false,
      });
    }
  });
  return Array.from(map.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

function isGroundedHybrid(hits) {
  if (!hits.length) return false;
  const top = hits[0];
  if (top.exactMatch) return true;
  if (top.lexicalScore < 6.0 && top.semanticScore < 0.855) return false;
  if (top.lexicalScore >= 6.0 || top.semanticScore >= 0.865) return true;
  return top.lexicalScore >= 3.0 && top.semanticScore >= 0.855;
}

function percentile(arr, p) {
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx] ?? 0;
}

function computeMetrics(records) {
  const grounded = records.filter((r) => r.expected_ids.length > 0);
  const ungrounded = records.filter((r) => r.expected_ids.length === 0);

  let top1 = 0;
  let top3 = 0;
  let recall3Sum = 0;
  let mrrSum = 0;
  let multiTotal = 0;
  let multiRecallSum = 0;

  for (const r of grounded) {
    const exp = new Set(r.expected_ids);
    const topIds = r.predicted_ids.slice(0, 3);
    if (topIds[0] && exp.has(topIds[0])) top1++;
    if (topIds.some((id) => exp.has(id))) top3++;

    const foundIn3 = r.expected_ids.filter((id) => topIds.includes(id)).length;
    recall3Sum += foundIn3 / r.expected_ids.length;

    if (r.expected_ids.length > 1) {
      multiTotal++;
      multiRecallSum += foundIn3 / r.expected_ids.length;
    }

    const firstRank = r.predicted_ids.findIndex((id) => exp.has(id));
    if (firstRank >= 0) mrrSum += 1 / (firstRank + 1);
  }

  const ungroundedCorrect = ungrounded.filter((r) => !r.marked_grounded).length;
  const latencies = records.map((r) => r.latency_ms);

  return {
    grounded_query_count: grounded.length,
    ungrounded_query_count: ungrounded.length,
    top1_accuracy: Number(((top1 / grounded.length) * 100).toFixed(2)),
    top3_accuracy: Number(((top3 / grounded.length) * 100).toFixed(2)),
    recall_at_3: Number(((recall3Sum / grounded.length) * 100).toFixed(2)),
    mrr: Number((mrrSum / grounded.length).toFixed(4)),
    multi_article_recall_at_3:
      multiTotal > 0 ? Number(((multiRecallSum / multiTotal) * 100).toFixed(2)) : null,
    ungrounded_refusal_accuracy:
      ungrounded.length > 0
        ? Number(((ungroundedCorrect / ungrounded.length) * 100).toFixed(2))
        : null,
    mean_latency_ms: Number((latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(2)),
    p95_latency_ms: Number(percentile(latencies, 95).toFixed(2)),
  };
}

async function main() {
  const articles = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'articles.json'), 'utf-8'));
  const meta = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'embedding_metadata.json'), 'utf-8'));
  const binBuf = fs.readFileSync(path.join(KB_DIR, 'embeddings.bin'));
  const vectors = new Float32Array(
    binBuf.buffer,
    binBuf.byteOffset,
    binBuf.byteLength / Float32Array.BYTES_PER_ELEMENT
  );
  const queries = JSON.parse(fs.readFileSync(EVAL_PATH, 'utf-8'));
  const searchLex = buildLexicalIndex(articles);

  console.log(`Loading ${meta.model_id} (${meta.dtype}) for evaluation of ${queries.length} queries...`);
  const tModel0 = performance.now();
  const extractor = await pipeline('feature-extraction', meta.model_id, { dtype: meta.dtype });
  const modelLoadMs = Math.round(performance.now() - tModel0);

  const lexRecords = [];
  const semRecords = [];
  const hybRecords = [];
  const failures = [];

  for (const item of queries) {
    // 1. Lexical
    const tL0 = performance.now();
    const lexHits = searchLex(item.query, item.scope, 20);
    const tL = performance.now() - tL0;
    lexRecords.push({
      id: item.id,
      expected_ids: item.expected_ids,
      predicted_ids: lexHits.map((h) => h.articleId),
      marked_grounded: lexHits.length > 0 && lexHits[0].score >= 4.0,
      latency_ms: tL,
    });

    // 2. Semantic
    const tS0 = performance.now();
    const out = await extractor(`${meta.query_prefix}${item.query}`, {
      pooling: 'mean',
      normalize: true,
    });
    const qVec = new Float32Array(out.data);
    const semHits = searchSemantic(qVec, vectors, meta, item.scope, 20);
    const tS = performance.now() - tS0;
    semRecords.push({
      id: item.id,
      expected_ids: item.expected_ids,
      predicted_ids: semHits.map((h) => h.articleId),
      marked_grounded: semHits.length > 0 && semHits[0].score >= 0.855,
      latency_ms: tS,
    });

    // 3. Hybrid
    const tH0 = performance.now();
    const hybHits = fuseRRF(lexHits, semHits, 10);
    const tH = tL + tS + (performance.now() - tH0);
    const groundedFlag = isGroundedHybrid(hybHits);
    hybRecords.push({
      id: item.id,
      expected_ids: item.expected_ids,
      predicted_ids: hybHits.map((h) => h.articleId),
      marked_grounded: groundedFlag,
      latency_ms: tH,
    });

    if (item.expected_ids.length > 0 && !item.expected_ids.includes(hybHits[0]?.articleId)) {
      failures.push({
        id: item.id,
        category: item.category,
        query: item.query,
        expected: item.expected_ids,
        got_top3: hybHits.slice(0, 3).map((h) => ({
          id: h.articleId,
          lex: Number(h.lexicalScore.toFixed(2)),
          sem: Number(h.semanticScore.toFixed(3)),
        })),
      });
    }
    if (item.expected_ids.length === 0 && groundedFlag) {
      failures.push({
        id: item.id,
        category: 'ungrounded_false_positive',
        query: item.query,
        expected: [],
        got_top3: hybHits.slice(0, 2).map((h) => ({
          id: h.articleId,
          lex: Number(h.lexicalScore.toFixed(2)),
          sem: Number(h.semanticScore.toFixed(3)),
        })),
      });
    }
  }

  const report = {
    evaluated_at: new Date().toISOString(),
    model_id: meta.model_id,
    dtype: meta.dtype,
    model_load_ms: modelLoadMs,
    total_queries: queries.length,
    results: {
      lexical_only: computeMetrics(lexRecords),
      semantic_only: computeMetrics(semRecords),
      hybrid_rrf: computeMetrics(hybRecords),
    },
    hybrid_top1_misses_and_false_positives: failures,
  };

  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf-8');

  console.log('\n=== SEARCH EVALUATION SUMMARY (60 queries) ===');
  for (const [name, m] of Object.entries(report.results)) {
    console.log(
      `${name.padEnd(14)} | Top-1: ${m.top1_accuracy}% | Top-3: ${m.top3_accuracy}% | ` +
        `Recall@3: ${m.recall_at_3}% | MRR: ${m.mrr} | Ungrounded Refusal: ${m.ungrounded_refusal_accuracy}% | ` +
        `Avg: ${m.mean_latency_ms}ms (P95: ${m.p95_latency_ms}ms)`
    );
  }
  console.log(`Hybrid Top-1 misses / false positives: ${failures.length}`);
  for (const f of failures) {
    console.log(`  - [${f.id}][${f.category}] "${f.query}" -> got ${f.got_top3[0]?.id} (lex=${f.got_top3[0]?.lex}, sem=${f.got_top3[0]?.sem})`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
