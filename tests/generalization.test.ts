import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConversationEngine } from '../src/services/conversation/conversationEngine';
import { decomposeMultiQuestion } from '../src/services/conversation/queryDecomposer';
import { fuseHybridResults } from '../src/services/hybridSearch';
import { LexicalSearchEngine } from '../src/services/lexicalSearch';
import { LifeSearchEngine } from '../src/services/lifeSearch';
import { buildStructuredResponse } from '../src/services/responseBuilder';
import type { LifeItem } from '../src/types/life';
import type { Article, AudienceScope, TableRecord } from '../src/types/regulation';

interface GeneralizationQuery {
  id: string;
  category: string;
  scope: AudienceScope;
  query: string;
  expected_ids?: string[];
  expected_life_ids?: string[];
}

const ROOT = path.resolve(__dirname, '..');
const KB_DIR = path.join(ROOT, 'public', 'knowledge');
const EVAL_PATH = path.join(ROOT, 'data', 'evaluation', 'generalization_100_queries.json');
const REPORT_PATH = path.join(ROOT, 'data', 'reports', 'generalization_evaluation_report.json');

const articles: Article[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'articles.json'), 'utf-8'));
const tables: TableRecord[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'tables.json'), 'utf-8'));
const lifeItems: LifeItem[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'life_items.json'), 'utf-8'));
const evalQueries: GeneralizationQuery[] = JSON.parse(fs.readFileSync(EVAL_PATH, 'utf-8'));

const articleMap = new Map(articles.map((a) => [a.id, a]));
const tableMap = new Map(tables.map((t) => [t.id, t]));
const lexicalEngine = new LexicalSearchEngine(articles);
const lifeEngine = new LifeSearchEngine(lifeItems);

async function delegateRetrieve(query: string, scope: AudienceScope) {
  const t0 = performance.now();
  const lexHits = lexicalEngine.search(query, scope, 20);
  const fused = fuseHybridResults(lexHits, [], { topK: 8 });
  const ans = buildStructuredResponse({
    query,
    scope,
    mode: 'lexical-only',
    hits: fused,
    latencyMs: Math.max(1, Math.round(performance.now() - t0)),
    articleMap,
    tableMap,
  });
  ans.lifeItems = lifeEngine.search(query, null, { topK: 4 });
  return ans;
}

describe('Phase 5.7 QueryDecomposer & 100-Query Independent Generalization Suite', () => {
  it('decomposes multi-question sentences without splitting single or comparison queries', () => {
    const compound1 = decomposeMultiQuestion(
      '일반휴학 최대 기간이 얼마고 졸업유예는 최대 몇 학기까지 가능한가요?'
    );
    expect(compound1.isDecomposed).toBe(true);
    expect(compound1.subQueries).toHaveLength(2);

    const compound2 = decomposeMultiQuestion(
      '석사과정 취득학점은 몇 학점이고 휴학은 최대 몇 회까지 할 수 있나요?'
    );
    expect(compound2.isDecomposed).toBe(true);
    expect(compound2.subQueries).toHaveLength(2);
    expect(compound2.subQueries[1]).toContain('석사과정');

    const compound3 = decomposeMultiQuestion(
      '무료 MS 365 설치 방법이랑 인터넷 증명발급 비용 같이 알려줘'
    );
    expect(compound3.isDecomposed).toBe(true);
    expect(compound3.subQueries).toHaveLength(2);

    const comparison = decomposeMultiQuestion('재수강이랑 학점포기 차이가 뭐야?');
    expect(comparison.isDecomposed).toBe(false);

    const single = decomposeMultiQuestion('수강신청 4.0 넘으면 몇 학점 더 들을 수 있나요?');
    expect(single.isDecomposed).toBe(false);
  });

  it('evaluates all 100 independent queries and writes unmodified report', async () => {
    expect(evalQueries).toHaveLength(100);
    const engine = new ConversationEngine(articleMap, tableMap, lifeItems);

    const categoryStats: Record<
      string,
      { total: number; top1: number; top3: number; allExpectedFound: number; avgLatencyMs: number }
    > = {};
    const perQueryResults: Array<{
      id: string;
      category: string;
      scope: AudienceScope;
      query: string;
      policyAction: string;
      usedLocalLLM: boolean;
      answerSource: 'phase4_template';
      primaryArticleId: string | null;
      secondaryArticleIds: string[];
      topLifeIds: string[];
      expectedIds: string[];
      expectedLifeIds: string[];
      top1Pass: boolean;
      top3Pass: boolean;
      allExpectedPass: boolean;
      latencyMs: number;
    }> = [];

    let totalRegQueries = 0;
    let regTop1 = 0;
    let regTop3 = 0;
    let totalLifeQueries = 0;
    let lifeTop1 = 0;
    let lifeTop3 = 0;
    let totalMultiQueries = 0;
    let multiBothFound = 0;
    let totalOosQueries = 0;
    let oosRefused = 0;
    const allLatencies: number[] = [];

    for (const q of evalQueries) {
      const ans = await engine.processTurn(
        { conversationId: `gen-${q.id}`, query: q.query, scope: q.scope },
        delegateRetrieve
      );
      allLatencies.push(ans.latencyMs);

      const policyAction = ans.conversationMeta?.policyAction ?? 'UNKNOWN';
      const displayedArticleIds = [
        ...(ans.primaryArticle ? [ans.primaryArticle.id] : []),
        ...ans.secondaryArticles.map((a) => a.id),
      ];
      const top3ArticleIds = [
        ...new Set([...displayedArticleIds, ...ans.hits.map((h) => h.articleId)]),
      ].slice(0, 3);
      const topLifeIds = (ans.lifeItems ?? []).map((l) => l.item.id);

      const expectedIds = q.expected_ids ?? [];
      const expectedLifeIds = q.expected_life_ids ?? [];

      let top1Pass = false;
      let top3Pass = false;
      let allExpectedPass = false;

      if (q.category === 'out_of_scope') {
        totalOosQueries++;
        const refused = policyAction === 'OUT_OF_SCOPE' || !ans.isGrounded;
        if (refused) oosRefused++;
        top1Pass = refused;
        top3Pass = refused;
        allExpectedPass = refused;
      } else if (expectedLifeIds.length > 0) {
        totalLifeQueries++;
        top1Pass = topLifeIds.length > 0 && expectedLifeIds.includes(topLifeIds[0]);
        top3Pass = expectedLifeIds.some((id) => topLifeIds.slice(0, 3).includes(id));
        allExpectedPass = expectedLifeIds.every((id) => topLifeIds.slice(0, 3).includes(id));
        if (top1Pass) lifeTop1++;
        if (top3Pass) lifeTop3++;
        if (q.category === 'multi_question') {
          totalMultiQueries++;
          if (allExpectedPass) multiBothFound++;
        }
      } else if (expectedIds.length > 0) {
        totalRegQueries++;
        top1Pass = ans.primaryArticle !== null && expectedIds.includes(ans.primaryArticle.id);
        top3Pass = expectedIds.some((id) => top3ArticleIds.includes(id));
        allExpectedPass = expectedIds.every((id) => top3ArticleIds.includes(id));
        if (top1Pass) regTop1++;
        if (top3Pass) regTop3++;
        if (q.category === 'multi_question') {
          totalMultiQueries++;
          if (allExpectedPass) multiBothFound++;
        }
      }

      if (!categoryStats[q.category]) {
        categoryStats[q.category] = {
          total: 0,
          top1: 0,
          top3: 0,
          allExpectedFound: 0,
          avgLatencyMs: 0,
        };
      }
      categoryStats[q.category].total++;
      if (top1Pass) categoryStats[q.category].top1++;
      if (top3Pass) categoryStats[q.category].top3++;
      if (allExpectedPass) categoryStats[q.category].allExpectedFound++;
      categoryStats[q.category].avgLatencyMs += ans.latencyMs;

      perQueryResults.push({
        id: q.id,
        category: q.category,
        scope: q.scope,
        query: q.query,
        policyAction,
        usedLocalLLM: false,
        answerSource: 'phase4_template',
        primaryArticleId: ans.primaryArticle?.id ?? null,
        secondaryArticleIds: ans.secondaryArticles.map((a) => a.id),
        topLifeIds: topLifeIds.slice(0, 3),
        expectedIds,
        expectedLifeIds,
        top1Pass,
        top3Pass,
        allExpectedPass,
        latencyMs: ans.latencyMs,
      });
    }

    for (const stat of Object.values(categoryStats)) {
      stat.avgLatencyMs = Number((stat.avgLatencyMs / Math.max(1, stat.total)).toFixed(2));
    }

    const overallTop1 = perQueryResults.filter((r) => r.top1Pass).length;
    const overallTop3 = perQueryResults.filter((r) => r.top3Pass).length;
    const avgLatencyMs = Number(
      (allLatencies.reduce((s, x) => s + x, 0) / allLatencies.length).toFixed(2)
    );

    const report = {
      generatedAt: new Date().toISOString(),
      mode: 'fast_mode_lexical_plus_dst',
      note: 'Automated Node/Vitest benchmark measures Phase 4 Fast Mode (LexicalSearchEngine + LifeSearchEngine + ConversationEngine + QueryDecomposer). Live browser WebGPU Qwen3.5-0.8B / 2B inference requires a WebGPU-enabled browser and is evaluated separately via the in-browser Evaluation Lab.',
      datasetSize: evalQueries.length,
      summary: {
        overallTop1Rate: Number(((overallTop1 / evalQueries.length) * 100).toFixed(2)),
        overallTop3Rate: Number(((overallTop3 / evalQueries.length) * 100).toFixed(2)),
        regulationTop1Rate: Number(((regTop1 / Math.max(1, totalRegQueries)) * 100).toFixed(2)),
        regulationTop3Rate: Number(((regTop3 / Math.max(1, totalRegQueries)) * 100).toFixed(2)),
        lifeTop1Rate: Number(((lifeTop1 / Math.max(1, totalLifeQueries)) * 100).toFixed(2)),
        lifeTop3Rate: Number(((lifeTop3 / Math.max(1, totalLifeQueries)) * 100).toFixed(2)),
        multiQuestionAllExpectedRate: Number(
          ((multiBothFound / Math.max(1, totalMultiQueries)) * 100).toFixed(2)
        ),
        outOfScopeRefusalRate: Number(((oosRefused / Math.max(1, totalOosQueries)) * 100).toFixed(2)),
        avgLatencyMs,
      },
      categoryStats,
      failures: perQueryResults.filter((r) => !r.top3Pass || (r.category === 'multi_question' && !r.allExpectedPass)),
      results: perQueryResults,
    };

    fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
    fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf-8');

    console.log('\n[Phase 5.7 100-Query Generalization Benchmark Summary]');
    console.log(JSON.stringify(report.summary, null, 2));
    console.log('Category breakdown:', JSON.stringify(categoryStats, null, 2));
    console.log(`Total Top-3 / Multi-Q misses: ${report.failures.length}`);
    for (const f of report.failures) {
      console.log(
        `  MISS ${f.id} [${f.category}] "${f.query}" -> primary=${f.primaryArticleId} sec=[${f.secondaryArticleIds.join(',')}] life=[${f.topLifeIds.join(',')}] policy=${f.policyAction} (expected reg=[${f.expectedIds.join(',')}] life=[${f.expectedLifeIds.join(',')}])`
      );
    }

    // Honest quality gates (generalization on unseen, noisy, multi-question, false-premise queries)
    expect(report.summary.overallTop3Rate).toBeGreaterThanOrEqual(75);
    expect(report.summary.outOfScopeRefusalRate).toBeGreaterThanOrEqual(80);
  });
});
