/// <reference lib="webworker" />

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
import { fuseHybridResults } from '../services/hybridSearch';
import { LexicalSearchEngine } from '../services/lexicalSearch';
import { LifeSearchEngine } from '../services/lifeSearch';
import { buildStructuredResponse } from '../services/responseBuilder';
import { SemanticSearchEngine } from '../services/semanticSearch';

export type WorkerRequest =
  | { type: 'INIT'; baseUrl: string; autoLoadModel?: boolean }
  | { type: 'LOAD_MODEL' }
  | {
      type: 'SEARCH';
      requestId: string;
      query: string;
      scope: AudienceScope;
      role?: UserRole;
      campus?: CampusOption;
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

async function handleSearch(
  requestId: string,
  query: string,
  scope: AudienceScope,
  role?: UserRole,
  campus?: CampusOption
) {
  const t0 = performance.now();
  try {
    if (!lexicalEngine) {
      throw new Error('검색 인덱스가 아직 준비되지 않았습니다.');
    }

    const lexicalHits = lexicalEngine.search(query, scope, 20);
    let mode: SearchMode = 'lexical-only';
    let finalHits = fuseHybridResults(lexicalHits, [], { topK: 8 });
    let qVec: Float32Array | null = null;

    if (semanticEngine && embeddingService.isReady() && manifest) {
      try {
        const cacheKey = query.trim().toLowerCase();
        const cached = queryEmbeddingCache.get(cacheKey);
        if (cached) {
          qVec = cached;
        } else {
          qVec = await embeddingService.embedQuery(query, manifest.embedding.query_prefix);
          if (queryEmbeddingCache.size > 100) {
            const firstKey = queryEmbeddingCache.keys().next().value;
            if (firstKey) queryEmbeddingCache.delete(firstKey);
          }
          queryEmbeddingCache.set(cacheKey, qVec);
        }
        const semanticHits = semanticEngine.search(qVec, scope, 20);
        finalHits = fuseHybridResults(lexicalHits, semanticHits, { topK: 8 });
        mode = 'hybrid';
      } catch {
        mode = 'lexical-only';
        qVec = null;
      }
    }

    // Unified Phase 2 search across campus life items (benefits, guides, graduation, scholarships, career, extracurricular, events)
    const matchedLifeItems = lifeEngine
      ? lifeEngine.search(query, qVec, { role, campus, topK: 4 })
      : [];

    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    const answer = buildStructuredResponse({
      query,
      scope,
      mode,
      hits: finalHits,
      latencyMs,
      articleMap,
      tableMap,
    });

    answer.lifeItems = matchedLifeItems;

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
  } else if (msg.type === 'SEARCH') {
    void handleSearch(msg.requestId, msg.query, msg.scope, msg.role, msg.campus);
  }
};
