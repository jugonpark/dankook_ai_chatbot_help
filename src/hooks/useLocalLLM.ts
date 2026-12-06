import { useCallback, useEffect, useRef, useState } from 'react';
import { requestFromWorker, rejectWorkerRequests } from '../services/workerRequests';
import { runPreRetrievalLLMQueryUnderstanding } from '../services/conversation/queryUnderstanding';
import { detectWebGPUCapability } from '../services/localLLM/deviceCapability';
import { enhanceAnswerWithLocalLLM } from '../services/localLLM/groundedGenerator';
import { getModelForMode } from '../services/localLLM/modelRegistry';
import type { PreRetrievalLLMUnderstanding } from '../types/conversation';
import type {
  AIMode,
  LocalLLMProgress,
  WebGPUCapabilityReport,
} from '../types/localLLM';
import type { StructuredAnswer } from '../types/regulation';
import type { LLMWorkerRequest, LLMWorkerResponse } from '../workers/llm.worker';

export function useLocalLLM() {
  const workerRef = useRef<Worker | null>(null);
  const workerGenRef = useRef(0);
  const readyModelRef = useRef<string | null>(null);
  const pendingGenRef = useRef(
    new Map<
      string,
      {
        resolve: (res: { text: string; latencyMs: number }) => void;
        reject: (err: Error) => void;
      }
    >()
  );

  const [aiMode, setAiMode] = useState<AIMode>('fast');
  const [capability, setCapability] = useState<WebGPUCapabilityReport | null>(null);
  const [progress, setProgress] = useState<LocalLLMProgress>({
    status: 'uninstalled',
    progress: 0,
    message: '모델 미설치 (빠른 대화 모드 사용 중)',
    activeModelId: null,
  });

  useEffect(() => {
    void detectWebGPUCapability().then((rep) => {
      setCapability(rep);
      if (!rep.supported) {
        setProgress({
          status: 'unsupported',
          progress: 0,
          message: rep.reason,
          activeModelId: null,
        });
      }
    });

    return () => {
      rejectWorkerRequests(pendingGenRef.current, new Error('로컬 AI 요청이 취소되었습니다.'));
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  const ensureWorker = useCallback(() => {
    if (workerRef.current) return workerRef.current;
    const myGen = ++workerGenRef.current;
    const worker = new Worker(new URL('../workers/llm.worker.ts', import.meta.url), {
      type: 'module',
    });
    const onFailure = () => {
      if (workerGenRef.current !== myGen) return;
      rejectWorkerRequests(pendingGenRef.current, new Error('로컬 AI 워커가 중단되었습니다.'));
      worker.terminate();
      workerRef.current = null;
      setAiMode('fast');
      setProgress({
        status: 'fallback',
        progress: 0,
        message: '로컬 AI 실행 오류로 빠른 대화 모드로 전환했습니다.',
        activeModelId: null,
      });
    };
    worker.onerror = onFailure;
    worker.onmessageerror = onFailure;
    worker.onmessage = (event: MessageEvent<LLMWorkerResponse>) => {
      if (workerGenRef.current !== myGen) return;
      const msg = event.data;
      if (msg.type === 'PROGRESS') {
        readyModelRef.current = msg.progress.status === 'ready' ? msg.progress.activeModelId : null;
        setProgress(msg.progress);
      } else if (msg.type === 'LOAD_ERROR') {
        readyModelRef.current = null;
        setAiMode('fast');
      } else if (msg.type === 'GENERATE_RESULT') {
        const p = pendingGenRef.current.get(msg.requestId);
        if (p) {
          p.resolve({ text: msg.text, latencyMs: msg.latencyMs });
          pendingGenRef.current.delete(msg.requestId);
        }
      } else if (msg.type === 'GENERATE_ERROR') {
        if (msg.deviceLost) {
          readyModelRef.current = null;
          setAiMode('fast');
          setProgress({
            status: 'fallback',
            progress: 0,
            message: 'GPU 메모리 부족 또는 장치 손실로 로컬 AI가 중단되어 빠른 대화 모드로 전환했습니다.',
            activeModelId: null,
            errorDetail: msg.error,
          });
        }
        const p = pendingGenRef.current.get(msg.requestId);
        if (p) {
          p.reject(new Error(msg.error));
          pendingGenRef.current.delete(msg.requestId);
        }
      }
    };
    workerRef.current = worker;
    return worker;
  }, []);

  const enableModeWithConsent = useCallback(
    (targetMode: AIMode) => {
      if (targetMode === 'fast') {
        setAiMode('fast');
        workerRef.current?.postMessage({ type: 'CANCEL_GENERATION' } satisfies LLMWorkerRequest);
        return;
      }
      if (!capability?.supported) {
        setAiMode('fast');
        return;
      }
      const spec = getModelForMode(targetMode, capability.shaderF16);
      if (!spec) return;

      setAiMode(targetMode);
      const worker = ensureWorker();
      worker.postMessage({ type: 'LOAD_MODEL', modelId: spec.id } satisfies LLMWorkerRequest);
    },
    [capability, ensureWorker]
  );

  // F10: Terminate worker immediately on unload/abort so in-flight model downloads actually stop
  // and late PROGRESS/LOAD_DONE messages can never overwrite the cancelled state.
  const unloadModel = useCallback(() => {
    workerGenRef.current++;
    readyModelRef.current = null;
    rejectWorkerRequests(pendingGenRef.current, new Error('로컬 AI 모델을 해제했습니다.'));
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setAiMode('fast');
    setProgress({
      status: 'uninstalled',
      progress: 0,
      message: '모델을 해제하고 빠른 대화 모드로 전환했습니다.',
      activeModelId: null,
    });
  }, []);

  const clearModelCache = useCallback((modelId: string) => {
    rejectWorkerRequests(pendingGenRef.current, new Error('로컬 AI 캐시를 삭제했습니다.'));
    setAiMode('fast');
    workerRef.current?.postMessage({ type: 'CLEAR_CACHE', modelId } satisfies LLMWorkerRequest);
  }, []);

  const cancelGeneration = useCallback(() => {
    workerRef.current?.postMessage({ type: 'CANCEL_GENERATION' } satisfies LLMWorkerRequest);
    for (const [, p] of pendingGenRef.current) {
      p.reject(new Error('생성이 취소되었습니다.'));
    }
    pendingGenRef.current.clear();
  }, []);

  const generateRaw = useCallback(
    (params: {
      systemPrompt: string;
      userPrompt: string;
      maxTokens: number;
      temperature: number;
      topP?: number;
    }) => {
      {
        const worker = workerRef.current;
        if (!worker) {
          return Promise.reject(new Error('LLM Worker가 초기화되지 않았습니다.'));
        }
        const requestId = `llm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        return requestFromWorker(worker, pendingGenRef.current, {
          type: 'GENERATE_JSON',
          requestId,
          ...params,
        } satisfies LLMWorkerRequest, 180_000, () => worker.postMessage({type:'CANCEL_GENERATION'} satisfies LLMWorkerRequest));
      }
    },
    []
  );

  const understandQueryBeforeRetrieval = useCallback(
    async (
      query: string,
      recentUserQueries: Array<string | import('../types/conversation').ConversationHistoryMessage> = []
    ): Promise<PreRetrievalLLMUnderstanding | undefined> => {
      if (aiMode !== 'advanced-ai') return undefined;
      if (progress.status !== 'ready') {
        return {
          usedLLM: false,
          fallbackReason: `고급 AI 모델 미준비(${progress.status}) — 규칙 기반 질문 이해로 폴백`,
        };
      }
      setProgress((prev) => ({ ...prev, status: 'analyzing', message: '질문 의도 분석 중…' }));
      try {
        return await runPreRetrievalLLMQueryUnderstanding({
          query,
          recentHistory: recentUserQueries,
          generate: generateRaw,
        });
      } finally {
        setProgress((prev) =>
          (prev.status === 'analyzing' || prev.status === 'generating') &&
          prev.activeModelId &&
          readyModelRef.current
            ? { ...prev, status: 'ready', message: 'AI 준비 완료' }
            : prev
        );
      }
    },
    [aiMode, progress.status, generateRaw]
  );

  const enhanceAnswer = useCallback(
    async (
      query: string,
      phase4Answer: StructuredAnswer,
      allArticleIds: Set<string>,
      recentUserQueries: string[] = [],
      recentHistory: import('../types/conversation').ConversationHistoryMessage[] = []
    ) => {
      if (aiMode === 'fast') {
        return phase4Answer;
      }
      if (progress.status !== 'ready' || !readyModelRef.current) {
        return {
          ...phase4Answer,
          localLLMMeta: {
            usedLocalLLM: false,
            modelId: progress.activeModelId,
            mode: aiMode,
            routingReason: progress.message || '로컬 AI 모델 준비 중',
            validationPassed: true,
            fallbackTriggered: true,
            fallbackReason:
              progress.status === 'downloading' || progress.status === 'initializing'
                ? `로컬 AI 모델 준비 중(${progress.progress}%)이어서 공식 근거 기반 빠른 답변을 먼저 표시했어요.`
                : !readyModelRef.current
                  ? 'GPU 메모리 부족 또는 장치 손실로 로컬 AI 실행이 중단되어 공식 근거 기반 검수 답변으로 전환했어요.'
                  : '로컬 AI 모델이 아직 준비되지 않아 공식 근거 기반 빠른 답변을 표시했어요.',
          },
        };
      }
      setProgress((prev) =>
        readyModelRef.current ? { ...prev, status: 'generating', message: '답변 생성 중…' } : prev
      );
      try {
        return await enhanceAnswerWithLocalLLM({
          query,
          mode: aiMode,
          llmStatus: 'ready',
          modelId: progress.activeModelId,
          phase4Answer,
          allArticleIds,
          recentUserQueries,
          recentHistory,
          generate: generateRaw,
        });
      } finally {
        setProgress((prev) =>
          (prev.status === 'analyzing' || prev.status === 'generating') &&
          prev.activeModelId &&
          readyModelRef.current
            ? { ...prev, status: 'ready', message: 'AI 준비 완료' }
            : prev
        );
      }
    },
    [aiMode, progress.status, progress.activeModelId, generateRaw]
  );

  return {
    aiMode,
    capability,
    progress,
    enableModeWithConsent,
    unloadModel,
    clearModelCache,
    cancelGeneration,
    understandQueryBeforeRetrieval,
    enhanceAnswer,
  };
}
