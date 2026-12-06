/// <reference lib="webworker" />

import type { PreRetrievalLLMUnderstanding } from '../types/conversation';
import type {
  AddendumRecord,
  CampusOption,
  LifeEmbeddingMetadata,
  LifeItem,
  UserRole,
} from '../types/life';
import type {
  Article,
  AudienceScope,
  EmbeddingMetadata,
  Manifest,
  ModelProgress,
  Regulation,
  SearchMode,
  StructuredAnswer,
  TableRecord,
} from '../types/regulation';
import { BrowserEmbeddingService } from '../services/embedding';
import { ConversationEngine } from '../services/conversation/conversationEngine';
import { createInitialDialogueState } from '../services/conversation/dialogueState';
import { extractEntities } from '../services/conversation/entityExtractor';
import { resolveTopic } from '../services/conversation/topicTracker';
import { fuseHybridResults } from '../services/hybridSearch';
import { LexicalSearchEngine } from '../services/lexicalSearch';
import { LifeSearchEngine } from '../services/lifeSearch';
import { buildStructuredResponse } from '../services/responseBuilder';
import {
  RegulationKnowledgeGraph,
  type RegulationKnowledgeGraphData,
} from '../services/retrieval/knowledgeGraph';
import {
  buildMultiQueryPlan,
  fuseMultiQueryRankings,
} from '../services/retrieval/multiQuery';
import { rerankCandidates } from '../services/retrieval/reranker';
import { SemanticSearchEngine } from '../services/semanticSearch';

export type WorkerRequest =
  | { type: 'INIT'; baseUrl: string; autoLoadModel?: boolean }
  | { type: 'LOAD_MODEL' }
  | { type: 'RESET_CONVERSATION'; conversationId: string }
  | { type: 'CANCEL_PENDING_TURN'; conversationId: string; history?: import('../types/conversation').ConversationHistoryMessage[] }
  | {
      type: 'SEARCH';
      requestId: string;
      conversationId?: string;
      query: string;
      scope: AudienceScope;
      role?: UserRole;
      campus?: CampusOption;
      preUnderstanding?: PreRetrievalLLMUnderstanding;
      history?: import('../types/conversation').ConversationHistoryMessage[];
      scopeOverride?: boolean;
    };

export type WorkerResponse =
  | {
      type: 'INIT_DONE';
      manifest: Manifest;
      regulations: Regulation[];
      articles: Article[];
      tables: TableRecord[];
      lifeItems: LifeItem[];
      recentAddenda: AddendumRecord[];
      vectorReady: boolean;
    }
  | { type: 'INIT_ERROR'; error: string }
  | { type: 'MODEL_PROGRESS'; progress: ModelProgress }
  | { type: 'SEARCH_RESULT'; requestId: string; answer: StructuredAnswer }
  | { type: 'SEARCH_ERROR'; requestId: string; error: string };

let manifest: Manifest | null = null;
let articleMap = new Map<string, Article>();
let tableMap = new Map<string, TableRecord>();
let lexicalEngine: LexicalSearchEngine | null = null;
let semanticEngine: SemanticSearchEngine | null = null;
let lifeEngine: LifeSearchEngine | null = null;
let knowledgeGraph: RegulationKnowledgeGraph | null = null;
let conversationEngine: ConversationEngine | null = null;
const embeddingService = new BrowserEmbeddingService();
const queryEmbeddingCache = new Map<string, Float32Array>();

function post(msg: WorkerResponse) {
  self.postMessage(msg);
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
  return (await res.json()) as T;
}

async function fetchJsonOptional<T>(url: string, fallback: T): Promise<T> {
  try {
    const res = await fetch(url);
    if (!res.ok) return fallback;
    return (await res.json()) as T;
  } catch {
    return fallback;
  }
}

async function loadModel() {
  if (!manifest || !semanticEngine) {
    post({
      type: 'MODEL_PROGRESS',
      progress: {
        state: 'error',
        progress: 0,
        message: '벡터 인덱스를 불러오지 못해 키워드 검색 모드로 동작합니다.',
        backend: 'none',
      },
    });
    return;
  }

  try {
    await embeddingService.load(
      manifest.embedding.model_id,
      manifest.embedding.dtype,
      (progress) => post({ type: 'MODEL_PROGRESS', progress })
    );
  } catch {
    // Error progress already emitted by BrowserEmbeddingService
  }
}

async function handleInit(baseUrl: string, autoLoadModel = true) {
  try {
    const cleanBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    const kbBase = `${cleanBase}knowledge/`;

    const [manifestData, regulations, articles, tables, lifeItems, recentAddenda] =
      await Promise.all([
        fetchJson<Manifest>(`${kbBase}manifest.json`),
        fetchJson<Regulation[]>(`${kbBase}regulations.json`),
        fetchJson<Article[]>(`${kbBase}articles.json`),
        fetchJson<TableRecord[]>(`${kbBase}tables.json`),
        fetchJsonOptional<LifeItem[]>(`${kbBase}life_items.json`, []),
        fetchJsonOptional<AddendumRecord[]>(`${kbBase}addenda_recent.json`, []),
      ]);

    manifest = manifestData;
    articleMap = new Map(articles.map((a) => [a.id, a]));
    tableMap = new Map(tables.map((t) => [t.id, t]));
    lexicalEngine = new LexicalSearchEngine(articles);
    conversationEngine = new ConversationEngine(articleMap, tableMap, lifeItems);

    // Load precomputed regulation vectors
    let vectorReady = false;
    try {
      const [embMeta, binRes] = await Promise.all([
        fetchJson<EmbeddingMetadata>(`${kbBase}embedding_metadata.json`),
        fetch(`${kbBase}${manifest.embedding.binary_file}`),
      ]);
      if (binRes.ok && embMeta.dataset_version === manifest.dataset_version) {
        const buf = await binRes.arrayBuffer();
        const vectors = new Float32Array(buf);
        semanticEngine = new SemanticSearchEngine(vectors, embMeta);
        vectorReady = true;
      }
    } catch {
      semanticEngine = null;
      vectorReady = false;
    }

    // Load precomputed Phase 2 life item vectors (non-blocking optional)
    let lifeVectors: Float32Array | null = null;
    let lifeEmbMeta: LifeEmbeddingMetadata | null = null;
    try {
      const [metaData, binRes] = await Promise.all([
        fetchJson<LifeEmbeddingMetadata>(`${kbBase}life_embedding_metadata.json`),
        fetch(`${kbBase}life_embeddings.bin`),
      ]);
      if (binRes.ok) {
        lifeVectors = new Float32Array(await binRes.arrayBuffer());
        lifeEmbMeta = metaData;
      }
    } catch {
      lifeVectors = null;
      lifeEmbMeta = null;
    }
    lifeEngine = new LifeSearchEngine(lifeItems, lifeVectors, lifeEmbMeta);

    post({
      type: 'INIT_DONE',
      manifest,
      regulations,
      articles,
      tables,
      lifeItems,
      recentAddenda,
      vectorReady,
    });

    // Load Knowledge Graph (702KB) non-blocking after INIT_DONE so first query is immediately ready
    void fetchJsonOptional<RegulationKnowledgeGraphData | null>(
      `${kbBase}knowledge_graph.json`,
      null
    ).then((kgData) => {
      if (kgData) knowledgeGraph = new RegulationKnowledgeGraph(kgData);
    });

    if (autoLoadModel && vectorReady) {
      void loadModel();
    }
  } catch (err) {
    post({
      type: 'INIT_ERROR',
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

async function getCachedQueryVector(text: string): Promise<Float32Array | null> {
  if (!semanticEngine || !embeddingService.isReady() || !manifest) return null;
  const cacheKey = text.trim().toLowerCase();
  const cached = queryEmbeddingCache.get(cacheKey);
  if (cached) return cached;
  try {
    const vec = await embeddingService.embedQuery(text, manifest.embedding.query_prefix);
    if (queryEmbeddingCache.size > 150) {
      const firstKey = queryEmbeddingCache.keys().next().value;
      if (firstKey) queryEmbeddingCache.delete(firstKey);
    }
    queryEmbeddingCache.set(cacheKey, vec);
    return vec;
  } catch {
    return null;
  }
}

async function executeHybridRetrieval(
  query: string,
  scope: AudienceScope,
  options: { role?: UserRole; campus?: CampusOption }
): Promise<StructuredAnswer> {
  const t0 = performance.now();
  if (!lexicalEngine) {
    throw new Error('검색 인덱스가 아직 준비되지 않았습니다.');
  }

  const qVec = await getCachedQueryVector(query);
  const mode: SearchMode = qVec && semanticEngine ? 'hybrid' : 'lexical-only';

  const entities = extractEntities(query);
  const topicRes = resolveTopic(
    query,
    createInitialDialogueState('worker-tmp', { studentType: scope }),
    entities
  );

  // 1. Multi-Query Retrieval (reusing Lexical + Semantic engines)
  const mqPlan = buildMultiQueryPlan({
    query,
    scope,
    activeTopic: topicRes.activeTopic,
    maxQueries: 3,
  });

  const rankedLists = [];
  for (const sub of mqPlan.queries) {
    const lexHits = lexicalEngine.search(sub.text, scope, 20);
    const subVec = sub.kind === 'original' ? qVec : await getCachedQueryVector(sub.text);
    const semHits = subVec && semanticEngine ? semanticEngine.search(subVec, scope, 15) : [];
    rankedLists.push({
      hits: fuseHybridResults(lexHits, semHits, { topK: 15 }),
      weight: sub.weight,
    });
  }

  let finalHits =
    rankedLists.length > 1
      ? fuseMultiQueryRankings(rankedLists, { topK: 15 })
      : rankedLists[0]?.hits ?? [];

  // 2. Context-Aware Reranking
  finalHits = rerankCandidates(finalHits, articleMap, {
    query,
    scope,
    activeTopic: topicRes.activeTopic,
    topK: 15,
  });

  // 3. Bounded Regulation Knowledge Graph Expansion (depth=1, official edges, preserves Top-3)
  if (knowledgeGraph) {
    finalHits = knowledgeGraph.expandCandidates(finalHits, articleMap, {
      scope,
      maxDepth: 1,
      maxAddedCandidates: 2,
      seedCount: 2,
    });
  }

  const matchedLifeItems = lifeEngine
    ? lifeEngine.search(query, qVec, { role: options.role, campus: options.campus, topK: 5 })
    : [];

  const latencyMs = Math.max(1, Math.round(performance.now() - t0));
  const answer = buildStructuredResponse({
    query,
    scope,
    mode,
    hits: finalHits.slice(0, 10),
    latencyMs,
    articleMap,
    tableMap,
  });

  answer.lifeItems = matchedLifeItems;
  return answer;
}

async function handleSearch(
  requestId: string,
  query: string,
  scope: AudienceScope,
  conversationId?: string,
  role?: UserRole,
  campus?: CampusOption,
  preUnderstanding?: PreRetrievalLLMUnderstanding,
  history?: import('../types/conversation').ConversationHistoryMessage[],
  scopeOverride?: boolean
) {
  try {
    if (conversationEngine && conversationId) {
      const answer = await conversationEngine.processTurn(
        { conversationId, query, scope, role, campus, preUnderstanding, history, scopeOverride },
        executeHybridRetrieval
      );
      post({ type: 'SEARCH_RESULT', requestId, answer });
      return;
    }
    const answer = await executeHybridRetrieval(query, scope, { role, campus });
    post({ type: 'SEARCH_RESULT', requestId, answer });
  } catch (err) {
    post({
      type: 'SEARCH_ERROR',
      requestId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (msg.type === 'INIT') {
    void handleInit(msg.baseUrl, msg.autoLoadModel ?? true);
  } else if (msg.type === 'LOAD_MODEL') {
    void loadModel();
  } else if (msg.type === 'RESET_CONVERSATION') {
    conversationEngine?.resetConversation(msg.conversationId);
  } else if (msg.type === 'CANCEL_PENDING_TURN') {
    conversationEngine?.cancelPendingTurn(msg.conversationId, msg.history);
  } else if (msg.type === 'SEARCH') {
    void handleSearch(
      msg.requestId,
      msg.query,
      msg.scope,
      msg.conversationId,
      msg.role,
      msg.campus,
      msg.preUnderstanding,
      msg.history,
      msg.scopeOverride
    );
  }
};
