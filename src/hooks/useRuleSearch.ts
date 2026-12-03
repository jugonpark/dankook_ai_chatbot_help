import { useCallback, useEffect, useRef, useState } from 'react';
import type { AddendumRecord, CampusOption, LifeItem, UserRole } from '../types/life';
import type {
  Article,
  AudienceScope,
  Manifest,
  ModelProgress,
  Regulation,
  StructuredAnswer,
  TableRecord,
} from '../types/regulation';
import type { WorkerRequest, WorkerResponse } from '../workers/search.worker';

const RECENT_KEY = 'dku-rule-finder:recent-articles';

export function useRuleSearch() {
  const workerRef = useRef<Worker | null>(null);
  const pendingRef = useRef(
    new Map<
      string,
      { resolve: (ans: StructuredAnswer) => void; reject: (err: Error) => void }
    >()
  );

  const [isReady, setIsReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [regulations, setRegulations] = useState<Regulation[]>([]);
  const [articles, setArticles] = useState<Article[]>([]);
  const [tables, setTables] = useState<TableRecord[]>([]);
  const [lifeItems, setLifeItems] = useState<LifeItem[]>([]);
  const [recentAddenda, setRecentAddenda] = useState<AddendumRecord[]>([]);
  const [modelProgress, setModelProgress] = useState<ModelProgress>({
    state: 'idle',
    progress: 0,
    message: '키워드 검색 즉시 사용 가능 · AI 의미 모델 대기 중',
  });
  const [recentArticleIds, setRecentArticleIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const worker = new Worker(new URL('../workers/search.worker.ts', import.meta.url), {
      type: 'module',
    });
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.type === 'INIT_DONE') {
        setManifest(msg.manifest);
        setRegulations(msg.regulations);
        setArticles(msg.articles);
        setTables(msg.tables);
        setLifeItems(msg.lifeItems);
        setRecentAddenda(msg.recentAddenda);
        setIsReady(true);
      } else if (msg.type === 'INIT_ERROR') {
        setInitError(msg.error);
      } else if (msg.type === 'MODEL_PROGRESS') {
        setModelProgress(msg.progress);
      } else if (msg.type === 'SEARCH_RESULT') {
        const pending = pendingRef.current.get(msg.requestId);
        if (pending) {
          pending.resolve(msg.answer);
          pendingRef.current.delete(msg.requestId);
        }
      } else if (msg.type === 'SEARCH_ERROR') {
        const pending = pendingRef.current.get(msg.requestId);
        if (pending) {
          pending.reject(new Error(msg.error));
          pendingRef.current.delete(msg.requestId);
        }
      }
    };

    const baseUrl = new URL(import.meta.env.BASE_URL || './', window.location.href).href;
    const initMsg: WorkerRequest = { type: 'INIT', baseUrl, autoLoadModel: true };
    worker.postMessage(initMsg);

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  const search = useCallback(
    (
      query: string,
      scope: AudienceScope,
      options?: { conversationId?: string; role?: UserRole; campus?: CampusOption }
    ): Promise<StructuredAnswer> => {
      return new Promise((resolve, reject) => {
        const worker = workerRef.current;
        if (!worker) {
          reject(new Error('검색 워커가 초기화되지 않았습니다.'));
          return;
        }
        const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        pendingRef.current.set(requestId, { resolve, reject });
        const req: WorkerRequest = {
          type: 'SEARCH',
          requestId,
          conversationId: options?.conversationId,
          query,
          scope,
          role: options?.role,
          campus: options?.campus,
        };
        worker.postMessage(req);
      });
    },
    []
  );

  const resetConversation = useCallback((conversationId: string) => {
    workerRef.current?.postMessage({
      type: 'RESET_CONVERSATION',
      conversationId,
    } satisfies WorkerRequest);
  }, []);

  const retryLoadModel = useCallback(() => {
    workerRef.current?.postMessage({ type: 'LOAD_MODEL' } satisfies WorkerRequest);
  }, []);

  const recordRecentArticle = useCallback((articleId: string) => {
    setRecentArticleIds((prev) => {
      const next = [articleId, ...prev.filter((id) => id !== articleId)].slice(0, 6);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);

  return {
    isReady,
    initError,
    manifest,
    regulations,
    articles,
    tables,
    lifeItems,
    recentAddenda,
    modelProgress,
    recentArticleIds,
    search,
    resetConversation,
    retryLoadModel,
    recordRecentArticle,
  };
}
