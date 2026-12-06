import fs from 'node:fs';
import path from 'node:path';
import { env, pipeline } from '@huggingface/transformers';
import { describe, expect, it } from 'vitest';
import { ConversationEngine } from '../src/services/conversation/conversationEngine';
import { createInitialDialogueState } from '../src/services/conversation/dialogueState';
import { extractEntities } from '../src/services/conversation/entityExtractor';
import { resolveTopic } from '../src/services/conversation/topicTracker';
import { fuseHybridResults } from '../src/services/hybridSearch';
import { LexicalSearchEngine } from '../src/services/lexicalSearch';
import { LifeSearchEngine } from '../src/services/lifeSearch';
import { buildStructuredResponse } from '../src/services/responseBuilder';
import {
  RegulationKnowledgeGraph,
  type RegulationKnowledgeGraphData,
} from '../src/services/retrieval/knowledgeGraph';
import {
  buildMultiQueryPlan,
  fuseMultiQueryRankings,
} from '../src/services/retrieval/multiQuery';
import { rerankCandidates } from '../src/services/retrieval/reranker';
import { SemanticSearchEngine } from '../src/services/semanticSearch';
import type { LifeEmbeddingMetadata, LifeItem } from '../src/types/life';
import type {
  Article,
  AudienceScope,
  EmbeddingMetadata,
  RankedHit,
  TableRecord,
} from '../src/types/regulation';

interface BlindQuery {
  id: string;
  category: string;
  scope: AudienceScope;
  context_turn1?: string;
  query: string;
  expected_ids?: string[];
  expected_life_ids?: string[];
}

const ROOT = path.resolve(__dirname, '..');
const KB_DIR = path.join(ROOT, 'public', 'knowledge');
const BLIND_PATH = path.join(ROOT, 'data', 'evaluation', 'final_blind_52_queries.json');
const REPORT_PATH = path.join(ROOT, 'data', 'reports', 'final_blind_benchmark_report.json');

const articles: Article[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'articles.json'), 'utf-8'));
const tables: TableRecord[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'tables.json'), 'utf-8'));
const lifeItems: LifeItem[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'life_items.json'), 'utf-8'));
const embMeta: EmbeddingMetadata = JSON.parse(
  fs.readFileSync(path.join(KB_DIR, 'embedding_metadata.json'), 'utf-8')
);
const lifeEmbMeta: LifeEmbeddingMetadata = JSON.parse(
  fs.readFileSync(path.join(KB_DIR, 'life_embedding_metadata.json'), 'utf-8')
);
const kgData: RegulationKnowledgeGraphData = JSON.parse(
  fs.readFileSync(path.join(KB_DIR, 'knowledge_graph.json'), 'utf-8')
);

const embBuf = fs.readFileSync(path.join(KB_DIR, 'embeddings.bin'));
const embVectors = new Float32Array(
  embBuf.buffer,
  embBuf.byteOffset,
  embBuf.byteLength / Float32Array.BYTES_PER_ELEMENT
);

const lifeEmbBuf = fs.readFileSync(path.join(KB_DIR, 'life_embeddings.bin'));
const lifeEmbVectors = new Float32Array(
  lifeEmbBuf.buffer,
  lifeEmbBuf.byteOffset,
  lifeEmbBuf.byteLength / Float32Array.BYTES_PER_ELEMENT
);

const articleMap = new Map(articles.map((a) => [a.id, a]));
const tableMap = new Map(tables.map((t) => [t.id, t]));
const lexicalEngine = new LexicalSearchEngine(articles);
const semanticEngine = new SemanticSearchEngine(embVectors, embMeta);
const lifeEngine = new LifeSearchEngine(lifeItems, lifeEmbVectors, lifeEmbMeta);
const knowledgeGraph = new RegulationKnowledgeGraph(kgData);

function p95(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].toFixed(2));
}

describe('Regression evaluation on the previously held-out 52-query set', () => {
  it(
    'compares C and G on 52 previously published queries; this rerun is not a new blind evaluation',
    async () => {
      env.allowRemoteModels = false;
      env.allowLocalModels = true;
      env.localModelPath = path.join(ROOT, 'node_modules', '@huggingface', 'transformers', '.cache');

      const extractor = await pipeline('feature-extraction', 'Xenova/multilingual-e5-small', {
        dtype: 'q8',
        local_files_only: true,
      });

      const vecCache = new Map<string, Float32Array>();
      async function embedQuery(text: string): Promise<Float32Array> {
        const hit = vecCache.get(text);
        if (hit) return hit;
        const out = await extractor(`query: ${text}`, { pooling: 'mean', normalize: true });
        const vec = new Float32Array(out.data as Float32Array);
        vecCache.set(text, vec);
        return vec;
      }

      const blindQueries: BlindQuery[] = JSON.parse(fs.readFileSync(BLIND_PATH, 'utf-8'));
      expect(blindQueries).toHaveLength(52);

      // Verify zero exact query overlap with Phase 5.7 dev/regression set
      const devQueries: Array<{ query: string }> = JSON.parse(
        fs.readFileSync(path.join(ROOT, 'data', 'evaluation', 'generalization_100_queries.json'), 'utf-8')
      );
      const devSet = new Set(devQueries.map((d) => d.query.trim()));
      for (const bq of blindQueries) {
        expect(devSet.has(bq.query.trim())).toBe(false);
      }

      async function evaluatePipeline(mode: 'C_hybrid_baseline' | 'G_final_pipeline') {
        const engine = new ConversationEngine(articleMap, tableMap, lifeItems);

        async function retrieve(query: string, scope: AudienceScope) {
          const t0 = performance.now();
          const qVec = await embedQuery(query);
          const entities = extractEntities(query);
          const topicRes = resolveTopic(
            query,
            createInitialDialogueState('tmp', { studentType: scope }),
            entities
          );

          let ranked: RankedHit[];
          if (mode === 'G_final_pipeline') {
            const plan = buildMultiQueryPlan({
              query,
              scope,
              activeTopic: topicRes.activeTopic,
              maxQueries: 3,
            });
            const lists: Array<{ hits: RankedHit[]; weight: number }> = [];
            for (const sub of plan.queries) {
              const lex = lexicalEngine.search(sub.text, scope, 20);
              const subVec = sub.kind === 'original' ? qVec : await embedQuery(sub.text);
              const sem = semanticEngine.search(subVec, scope, 15);
              lists.push({ hits: fuseHybridResults(lex, sem, { topK: 15 }), weight: sub.weight });
            }
            ranked = fuseMultiQueryRankings(lists, { topK: 15 });
            ranked = rerankCandidates(ranked, articleMap, {
              query,
              scope,
              activeTopic: topicRes.activeTopic,
              topK: 15,
            });
            ranked = knowledgeGraph.expandCandidates(ranked, articleMap, {
              scope,
              maxDepth: 1,
              maxAddedCandidates: 2,
              seedCount: 2,
            });
          } else {
            const lex = lexicalEngine.search(query, scope, 20);
            const sem = semanticEngine.search(qVec, scope, 15);
            ranked = fuseHybridResults(lex, sem, { topK: 15 });
          }

          const ans = buildStructuredResponse({
            query,
            scope,
            mode: 'hybrid',
            hits: ranked.slice(0, 10),
            latencyMs: Math.max(1, Math.round(performance.now() - t0)),
            articleMap,
            tableMap,
          });
          ans.lifeItems = lifeEngine.search(query, qVec, { topK: 5 });
          return ans;
        }

        let totalReg = 0;
        let regTop1 = 0;
        let regTop3 = 0;
        let regRecall5 = 0;
        let regMrrSum = 0;
        let totalLife = 0;
        let lifeTop1 = 0;
        let lifeTop3 = 0;
        let totalMulti = 0;
        let multiAllFound = 0;
        let totalOos = 0;
        let oosRefused = 0;
        const latencies: number[] = [];
        const misses: Array<{ id: string; category: string; query: string; got: string | null; exp: string[] }> = [];

        for (const q of blindQueries) {
          const convId = `blind-${mode}-${q.id}`;
          if (q.context_turn1) {
            await engine.processTurn(
              { conversationId: convId, query: q.context_turn1, scope: q.scope },
              retrieve
            );
          }

          const t0 = performance.now();
          const ans = await engine.processTurn(
            { conversationId: convId, query: q.query, scope: q.scope },
            retrieve
          );
          latencies.push(performance.now() - t0);

          const policy = ans.conversationMeta?.policyAction ?? 'UNKNOWN';
          const displayedIds = [
            ...(ans.primaryArticle ? [ans.primaryArticle.id] : []),
            ...ans.secondaryArticles.map((a) => a.id),
          ];
          const rankedIds = [...new Set([...displayedIds, ...ans.hits.map((h) => h.articleId)])];
          const lifeIds = (ans.lifeItems ?? []).map((l) => l.item.id);
          const expReg = q.expected_ids ?? [];
          const expLife = q.expected_life_ids ?? [];

          if (q.category === 'out_of_scope') {
            totalOos++;
            const ok = policy === 'OUT_OF_SCOPE' || !ans.isGrounded;
            if (ok) oosRefused++;
            else misses.push({ id: q.id, category: q.category, query: q.query, got: ans.primaryArticle?.id ?? null, exp: [] });
          } else if (expLife.length > 0) {
            totalLife++;
            const top1 = lifeIds.length > 0 && expLife.includes(lifeIds[0]);
            const top3 = expLife.some((id) => lifeIds.slice(0, 3).includes(id));
            if (top1) lifeTop1++;
            if (top3) lifeTop3++;
            else misses.push({ id: q.id, category: q.category, query: q.query, got: lifeIds[0] ?? null, exp: expLife });
            if (q.category === 'multi_article') {
              totalMulti++;
              if (expLife.every((id) => lifeIds.slice(0, 3).includes(id))) multiAllFound++;
            }
          } else if (expReg.length > 0) {
            totalReg++;
            const relSet = new Set(expReg);
            const top1 = ans.primaryArticle !== null && relSet.has(ans.primaryArticle.id);
            const top3 = expReg.some((id) => rankedIds.slice(0, 3).includes(id));
            const r5 = expReg.some((id) => rankedIds.slice(0, 5).includes(id));
            if (top1) regTop1++;
            if (top3) regTop3++;
            else misses.push({ id: q.id, category: q.category, query: q.query, got: ans.primaryArticle?.id ?? null, exp: expReg });
            if (r5) regRecall5++;
            const idx = rankedIds.findIndex((id) => relSet.has(id));
            if (idx >= 0) regMrrSum += 1 / (idx + 1);

            if (q.category === 'multi_article') {
              totalMulti++;
              if (expReg.every((id) => rankedIds.slice(0, 3).includes(id))) multiAllFound++;
            }
          }
        }

        const overallTop1 = regTop1 + lifeTop1 + oosRefused;
        const overallTop3 = regTop3 + lifeTop3 + oosRefused;
        return {
          summary: {
            overallTop1Rate: Number(((overallTop1 / blindQueries.length) * 100).toFixed(2)),
            overallTop3Rate: Number(((overallTop3 / blindQueries.length) * 100).toFixed(2)),
            regulationTop1Rate: Number(((regTop1 / Math.max(1, totalReg)) * 100).toFixed(2)),
            regulationTop3Rate: Number(((regTop3 / Math.max(1, totalReg)) * 100).toFixed(2)),
            regulationRecall5: Number(((regRecall5 / Math.max(1, totalReg)) * 100).toFixed(2)),
            regulationMRR: Number((regMrrSum / Math.max(1, totalReg)).toFixed(4)),
            lifeTop1Rate: Number(((lifeTop1 / Math.max(1, totalLife)) * 100).toFixed(2)),
            lifeTop3Rate: Number(((lifeTop3 / Math.max(1, totalLife)) * 100).toFixed(2)),
            multiArticleAllExpectedRate: Number(
              ((multiAllFound / Math.max(1, totalMulti)) * 100).toFixed(2)
            ),
            outOfScopeRefusalRate: Number(((oosRefused / Math.max(1, totalOos)) * 100).toFixed(2)),
            avgLatencyMs: Number(
              (latencies.reduce((s, x) => s + x, 0) / latencies.length).toFixed(2)
            ),
            p95LatencyMs: p95(latencies),
          },
          misses,
        };
      }

      const baseline = await evaluatePipeline('C_hybrid_baseline');
      const finalG = await evaluatePipeline('G_final_pipeline');

      const report = {
        generatedAt: new Date().toISOString(),
        dataset: 'data/evaluation/final_blind_52_queries.json (52 previously held-out queries, now a regression set)',
        note: 'Regression rerun after reliability changes. These queries and their failures have been inspected; this is not a new blind or single-pass evaluation.',
        baseline_C_hybrid: baseline,
        final_G_pipeline: finalG,
      };

      fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
      fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf-8');

      console.log('\n[Previously Held-Out 52-Query Regression Evaluation]');
      console.table({
        C_hybrid_baseline: baseline.summary,
        G_final_pipeline: finalG.summary,
      });
      console.log(`Final G blind Top-3 misses (${finalG.misses.length}):`, finalG.misses);

      expect(finalG.summary.overallTop3Rate).toBeGreaterThanOrEqual(85);
      expect(finalG.summary.outOfScopeRefusalRate).toBe(100);
    },
    120_000
  );
});
