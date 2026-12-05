import { useCallback, useEffect, useRef, useState } from 'react';
import { detectWebGPUCapability } from '../services/localLLM/deviceCapability';
import { enhanceAnswerWithLocalLLM } from '../services/localLLM/groundedGenerator';
import { getModelForMode } from '../services/localLLM/modelRegistry';
import type {
  AIMode,
  LocalLLMProgress,
  WebGPUCapabilityReport,
} from '../types/localLLM';
import type { StructuredAnswer } from '../types/regulation';
import type { LLMWorkerRequest, LLMWorkerResponse } from '../workers/llm.worker';

export function useLocalLLM() {
  const workerRef = useRef<Worker | null>(null);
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
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  const ensureWorker = useCallback(() => {
    if (workerRef.current) return workerRef.current;
    const worker = new Worker(new URL('../workers/llm.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent<LLMWorkerResponse>) => {
      const msg = event.data;
      if (msg.type === 'PROGRESS') {
        setProgress(msg.progress);
      } else if (msg.type === 'LOAD_ERROR') {
        setAiMode('fast');
      } else if (msg.type === 'GENERATE_RESULT') {
        const p = pendingGenRef.current.get(msg.requestId);
        if (p) {
          p.resolve({ text: msg.text, latencyMs: msg.latencyMs });
          pendingGenRef.current.delete(msg.requestId);
        }
      } else if (msg.type === 'GENERATE_ERROR') {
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

  const unloadModel = useCallback(() => {
    setAiMode('fast');
    workerRef.current?.postMessage({ type: 'UNLOAD_MODEL' } satisfies LLMWorkerRequest);
  }, []);

  const clearModelCache = useCallback((modelId: string) => {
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
      return new Promise<{ text: string; latencyMs: number }>((resolve, reject) => {
        const worker = workerRef.current;
        if (!worker) {
          reject(new Error('LLM Worker가 초기화되지 않았습니다.'));
          return;
        }
        const requestId = `llm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        pendingGenRef.current.set(requestId, { resolve, reject });
        worker.postMessage({
          type: 'GENERATE_JSON',
          requestId,
          ...params,
        } satisfies LLMWorkerRequest);
      });
    },
    []
  );

  const enhanceAnswer = useCallback(
    async (
      query: string,
      phase4Answer: StructuredAnswer,
      allArticleIds: Set<string>,
      recentUserQueries: string[] = []
    ) => {
      if (aiMode === 'fast') {
        return phase4Answer;
      }
      if (progress.status !== 'ready') {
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
                : '로컬 AI 모델이 아직 준비되지 않아 공식 근거 기반 빠른 답변을 표시했어요.',
          },
        };
      }
      setProgress((prev) => ({ ...prev, status: 'generating', message: '답변 생성 중…' }));
      try {
        return await enhanceAnswerWithLocalLLM({
          query,
          mode: aiMode,
          llmStatus: 'ready',
          modelId: progress.activeModelId,
          phase4Answer,
          allArticleIds,
          recentUserQueries,
          generate: generateRaw,
        });
      } finally {
        setProgress((prev) =>
          prev.activeModelId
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
    enhanceAnswer,
  };
}
