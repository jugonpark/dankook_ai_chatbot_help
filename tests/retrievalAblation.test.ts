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

interface EvalQuery {
  id: string;
  category: string;
  scope: AudienceScope;
  query: string;
  expected_ids?: string[];
  expected_life_ids?: string[];
}

type PipelineMode =
  | 'A_lexical'
  | 'B_semantic'
  | 'C_hybrid'
  | 'D_hybrid_multiquery'
  | 'E_hybrid_rerank'
  | 'F_hybrid_mq_rerank'
  | 'G_hybrid_mq_rerank_kg';

const ROOT = path.resolve(__dirname, '..');
const KB_DIR = path.join(ROOT, 'public', 'knowledge');
const DEV_EVAL_PATH = path.join(ROOT, 'data', 'evaluation', 'generalization_100_queries.json');
const REPORT_PATH = path.join(ROOT, 'data', 'reports', 'ablation_benchmark_report.json');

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

function computeNdcgAtK(rankedIds: string[], relevantSet: Set<string>, k: number): number {
  let dcg = 0;
  for (let i = 0; i < Math.min(k, rankedIds.length); i++) {
    if (relevantSet.has(rankedIds[i])) {
      dcg += 1 / Math.log2(i + 2);
    }
  }
  const idealHits = Math.min(k, relevantSet.size);
  let idcg = 0;
  for (let i = 0; i < idealHits; i++) {
    idcg += 1 / Math.log2(i + 2);
  }
  return idcg > 0 ? dcg / idcg : 0;
}

function p95(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  return Number(sorted[idx].toFixed(2));
}

describe('Phase 5.8 Retrieval Ablation Study (A through G with real ONNX multilingual-e5-small)', () => {
  it(
    'runs A-G ablation on 100 dev/regression queries and writes unmodified benchmark report',
    async () => {
      // Load cached local ONNX Xenova/multilingual-e5-small (zero network calls)
      env.allowRemoteModels = false;
      env.allowLocalModels = true;
      env.localModelPath = path.join(ROOT, 'node_modules', '@huggingface', 'transformers', '.cache');

      const extractor = await pipeline('feature-extraction', 'Xenova/multilingual-e5-small', {
        dtype: 'q8',
        local_files_only: true,
      });

      const queryVectorCache = new Map<string, Float32Array>();
      async function embedQuery(text: string): Promise<Float32Array> {
        const cached = queryVectorCache.get(text);
        if (cached) return cached;
        const out = await extractor(`query: ${text}`, { pooling: 'mean', normalize: true });
        const vec = new Float32Array(out.data as Float32Array);
        queryVectorCache.set(text, vec);
        return vec;
      }

      const evalQueries: EvalQuery[] = JSON.parse(fs.readFileSync(DEV_EVAL_PATH, 'utf-8'));

      // Pre-warm embeddings for all 100 queries once so latency reflects search+rerank+KG cleanly
      const embedLatencies: number[] = [];
      for (const q of evalQueries) {
        const te0 = performance.now();
        await embedQuery(q.query);
        embedLatencies.push(performance.now() - te0);
      }

      const modes: PipelineMode[] = [
        'A_lexical',
        'B_semantic',
        'C_hybrid',
        'D_hybrid_multiquery',
        'E_hybrid_rerank',
        'F_hybrid_mq_rerank',
        'G_hybrid_mq_rerank_kg',
      ];

      const modeSummaries: Record<string, Record<string, number>> = {};

      for (const mode of modes) {
        const engine = new ConversationEngine(articleMap, tableMap, lifeItems);

        async function runRetrieve(query: string, scope: AudienceScope) {
          const t0 = performance.now();
          const useSem = mode !== 'A_lexical';
          const useLex = mode !== 'B_semantic';
          const useMQ =
            mode === 'D_hybrid_multiquery' ||
            mode === 'F_hybrid_mq_rerank' ||
            mode === 'G_hybrid_mq_rerank_kg';
          const useRerank =
            mode === 'E_hybrid_rerank' ||
            mode === 'F_hybrid_mq_rerank' ||
            mode === 'G_hybrid_mq_rerank_kg';
          const useKG = mode === 'G_hybrid_mq_rerank_kg';

          const qVec = useSem ? await embedQuery(query) : null;
          const entities = extractEntities(query);
          const topicRes = resolveTopic(
            query,
            createInitialDialogueState('tmp', { studentType: scope }),
            entities
          );

          let ranked: RankedHit[];
          if (useMQ) {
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
              const sem = subVec ? semanticEngine.search(subVec, scope, 15) : [];
              lists.push({
                hits: fuseHybridResults(lex, sem, { topK: 15 }),
                weight: sub.weight,
              });
            }
            ranked = fuseMultiQueryRankings(lists, { topK: 15 });
          } else {
            const lex = useLex ? lexicalEngine.search(query, scope, 20) : [];
            const sem = useSem && qVec ? semanticEngine.search(qVec, scope, 15) : [];
            ranked = fuseHybridResults(lex, sem, { topK: 15 });
          }

          if (useRerank) {
            ranked = rerankCandidates(ranked, articleMap, {
              query,
              scope,
              activeTopic: topicRes.activeTopic,
              topK: 15,
            });
          }

          if (useKG) {
            ranked = knowledgeGraph.expandCandidates(ranked, articleMap, {
              scope,
              maxDepth: 1,
              maxAddedCandidates: 2,
              seedCount: 2,
            });
          }

          const ans = buildStructuredResponse({
            query,
            scope,
            mode: useSem ? 'hybrid' : 'lexical-only',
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
        let regRecall10 = 0;
        let regMrrSum = 0;
        let regNdcg5Sum = 0;

        let totalLife = 0;
        let lifeTop1 = 0;
        let lifeTop3 = 0;

        let totalMulti = 0;
        let multiBothFound = 0;

        let totalOos = 0;
        let oosRefused = 0;

        let totalSecondaryDisplayed = 0;
        let unnecessarySecondary = 0;
        let exceptionExpectedTotal = 0;
        let exceptionMissed = 0;

        const latencies: number[] = [];

        for (const q of evalQueries) {
          const tTurn0 = performance.now();
          const ans = await engine.processTurn(
            { conversationId: `abl-${mode}-${q.id}`, query: q.query, scope: q.scope },
            runRetrieve
          );
          latencies.push(performance.now() - tTurn0);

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
            if (policy === 'OUT_OF_SCOPE' || !ans.isGrounded) oosRefused++;
          } else if (expLife.length > 0) {
            totalLife++;
            const top1 = lifeIds.length > 0 && expLife.includes(lifeIds[0]);
            const top3 = expLife.some((id) => lifeIds.slice(0, 3).includes(id));
            if (top1) lifeTop1++;
            if (top3) lifeTop3++;
            if (q.category === 'multi_question') {
              totalMulti++;
              if (expLife.every((id) => lifeIds.slice(0, 3).includes(id))) multiBothFound++;
            }
          } else if (expReg.length > 0) {
            totalReg++;
            const relSet = new Set(expReg);
            const top1 = ans.primaryArticle !== null && relSet.has(ans.primaryArticle.id);
            const top3 = expReg.some((id) => rankedIds.slice(0, 3).includes(id));
            const r5 = expReg.some((id) => rankedIds.slice(0, 5).includes(id));
            const r10 = expReg.some((id) => rankedIds.slice(0, 10).includes(id));
            if (top1) regTop1++;
            if (top3) regTop3++;
            if (r5) regRecall5++;
            if (r10) regRecall10++;

            const firstHitRank = rankedIds.findIndex((id) => relSet.has(id));
            if (firstHitRank >= 0) regMrrSum += 1 / (firstHitRank + 1);
            regNdcg5Sum += computeNdcgAtK(rankedIds, relSet, 5);

            if (q.category === 'multi_question') {
              totalMulti++;
              if (expReg.every((id) => rankedIds.slice(0, 3).includes(id))) multiBothFound++;
            }

            // Unnecessary evidence rate (secondary articles not in expected set & not direct ref)
            for (const sec of ans.secondaryArticles) {
              totalSecondaryDisplayed++;
              if (!relSet.has(sec.id)) unnecessarySecondary++;
            }

            // Essential exception coverage on false_premise / exception-bearing expected articles
            const expArts = expReg.map((id) => articleMap.get(id)).filter(Boolean) as Article[];
            if (expArts.some((a) => a.exceptions.length > 0) && q.category === 'false_premise') {
              exceptionExpectedTotal++;
              if (ans.exceptions.length === 0) exceptionMissed++;
            }
          }
        }

        const overallTop1 = regTop1 + lifeTop1 + oosRefused;
        const overallTop3 = regTop3 + lifeTop3 + oosRefused;
        const avgLat = latencies.reduce((s, x) => s + x, 0) / latencies.length;

        modeSummaries[mode] = {
          overallTop1Rate: Number(((overallTop1 / evalQueries.length) * 100).toFixed(2)),
          overallTop3Rate: Number(((overallTop3 / evalQueries.length) * 100).toFixed(2)),
          regulationTop1Rate: Number(((regTop1 / Math.max(1, totalReg)) * 100).toFixed(2)),
          regulationTop3Rate: Number(((regTop3 / Math.max(1, totalReg)) * 100).toFixed(2)),
          regulationRecall5: Number(((regRecall5 / Math.max(1, totalReg)) * 100).toFixed(2)),
          regulationRecall10: Number(((regRecall10 / Math.max(1, totalReg)) * 100).toFixed(2)),
          regulationMRR: Number((regMrrSum / Math.max(1, totalReg)).toFixed(4)),
          regulationNDCG5: Number((regNdcg5Sum / Math.max(1, totalReg)).toFixed(4)),
          lifeTop1Rate: Number(((lifeTop1 / Math.max(1, totalLife)) * 100).toFixed(2)),
          lifeTop3Rate: Number(((lifeTop3 / Math.max(1, totalLife)) * 100).toFixed(2)),
          multiQuestionAllExpectedRate: Number(
            ((multiBothFound / Math.max(1, totalMulti)) * 100).toFixed(2)
          ),
          outOfScopeRefusalRate: Number(((oosRefused / Math.max(1, totalOos)) * 100).toFixed(2)),
          unnecessarySecondaryRate: Number(
            ((unnecessarySecondary / Math.max(1, totalSecondaryDisplayed)) * 100).toFixed(2)
          ),
          exceptionMissRate: Number(
            ((exceptionMissed / Math.max(1, exceptionExpectedTotal)) * 100).toFixed(2)
          ),
          avgLatencyMs: Number(avgLat.toFixed(2)),
          p95LatencyMs: p95(latencies),
        };
      }

      const report = {
        generatedAt: new Date().toISOString(),
        dataset: 'data/evaluation/generalization_100_queries.json (dev/regression 100 queries)',
        embeddingModel: 'Xenova/multilingual-e5-small (q8, local ONNX)',
        avgQueryEmbedLatencyMs: Number(
          (embedLatencies.reduce((s, x) => s + x, 0) / embedLatencies.length).toFixed(2)
        ),
        p95QueryEmbedLatencyMs: p95(embedLatencies),
        ablation: modeSummaries,
      };

      fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
      fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf-8');

      console.log('\n[Phase 5.8 A-G Ablation Study Summary]');
      console.table(modeSummaries);

      // Verify full pipeline G improves or matches baseline C without regressing
      expect(modeSummaries.G_hybrid_mq_rerank_kg.overallTop1Rate).toBeGreaterThanOrEqual(
        modeSummaries.C_hybrid.overallTop1Rate
      );
      expect(modeSummaries.G_hybrid_mq_rerank_kg.overallTop3Rate).toBeGreaterThanOrEqual(
        modeSummaries.C_hybrid.overallTop3Rate
      );
    },
    120_000
  );
});
