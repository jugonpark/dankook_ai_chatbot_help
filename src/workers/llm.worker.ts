/// <reference lib="webworker" />

import { CreateMLCEngine, deleteModelAllInfoInCache, type MLCEngine } from '@mlc-ai/web-llm';
import type { LocalLLMProgress } from '../types/localLLM';

export type LLMWorkerRequest =
  | { type: 'LOAD_MODEL'; modelId: string }
  | { type: 'UNLOAD_MODEL' }
  | { type: 'CLEAR_CACHE'; modelId: string }
  | { type: 'CANCEL_GENERATION' }
  | {
      type: 'GENERATE_JSON';
      requestId: string;
      systemPrompt: string;
      userPrompt: string;
      maxTokens: number;
      temperature: number;
      topP?: number;
    };

export type LLMWorkerResponse =
  | { type: 'PROGRESS'; progress: LocalLLMProgress }
  | { type: 'LOAD_DONE'; modelId: string; loadTimeMs: number }
  | { type: 'LOAD_ERROR'; error: string }
  | { type: 'UNLOAD_DONE' }
  | { type: 'CACHE_CLEARED'; modelId: string }
  | {
      type: 'GENERATE_RESULT';
      requestId: string;
      text: string;
      latencyMs: number;
      tokensPerSec?: number;
    }
  | { type: 'GENERATE_ERROR'; requestId: string; error: string; cancelled?: boolean; deviceLost?: boolean };

let engine: MLCEngine | null = null;
let loadedModelId: string | null = null;
let cancelRequested = false;

function post(msg: LLMWorkerResponse) {
  self.postMessage(msg);
}

async function unloadCurrentEngine(): Promise<void> {
  if (engine) {
    try {
      await engine.unload();
    } catch {
      // Ignore cleanup errors on lost GPU device
    }
    engine = null;
    loadedModelId = null;
  }
}

async function handleLoadModel(modelId: string): Promise<void> {
  const t0 = performance.now();
  try {
    if (loadedModelId === modelId && engine) {
      post({
        type: 'PROGRESS',
        progress: {
          status: 'ready',
          progress: 100,
          message: '로컬 AI 모델이 이미 준비되어 있습니다.',
          activeModelId: modelId,
        },
      });
      post({ type: 'LOAD_DONE', modelId, loadTimeMs: 0 });
      return;
    }

    // Safely release previous model VRAM before loading another model
    await unloadCurrentEngine();

    post({
      type: 'PROGRESS',
      progress: {
        status: 'downloading',
        progress: 2,
        message: '로컬 AI 모델 파일을 준비하는 중…',
        activeModelId: modelId,
      },
    });

    engine = await CreateMLCEngine(modelId, {
      initProgressCallback: (report) => {
        const pct = Math.min(99, Math.max(1, Math.round((report.progress ?? 0) * 100)));
        const isInit = /loading|finish|shader|compile/i.test(report.text ?? '');
        post({
          type: 'PROGRESS',
          progress: {
            status: isInit ? 'initializing' : 'downloading',
            progress: pct,
            message: report.text || `모델 준비 중 (${pct}%)`,
            activeModelId: modelId,
          },
        });
      },
    });

    loadedModelId = modelId;
    const loadTimeMs = Math.round(performance.now() - t0);
    post({
      type: 'PROGRESS',
      progress: {
        status: 'ready',
        progress: 100,
        message: 'AI 준비 완료',
        activeModelId: modelId,
      },
    });
    post({ type: 'LOAD_DONE', modelId, loadTimeMs });
  } catch (err) {
    await unloadCurrentEngine();
    const msg = err instanceof Error ? err.message : String(err);
    const isOom = /memory|oom|allocation|buffer/i.test(msg);
    const isDeviceLost = /device\s*lost|gpu/i.test(msg);
    const friendly = isOom
      ? '기기 메모리가 부족하여 로컬 AI 모델을 실행할 수 없습니다. 빠른 대화 모드로 전환합니다.'
      : isDeviceLost
        ? 'GPU 연결이 중단되었습니다. 빠른 대화 모드로 안전하게 전환합니다.'
        : `모델 초기화 실패: ${msg}`;

    post({
      type: 'PROGRESS',
      progress: {
        status: 'fallback',
        progress: 0,
        message: friendly,
        activeModelId: null,
        errorDetail: msg,
      },
    });
    post({ type: 'LOAD_ERROR', error: friendly });
  }
}

async function handleGenerate(
  requestId: string,
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number,
  temperature: number,
  topP?: number
): Promise<void> {
  if (!engine || !loadedModelId) {
    post({ type: 'GENERATE_ERROR', requestId, error: '로컬 AI 모델이 로드되지 않았습니다.' });
    return;
  }

  cancelRequested = false;
  const t0 = performance.now();

  try {
    const reply = await engine.chat.completions.create({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature,
      top_p: topP ?? 0.85,
      max_tokens: maxTokens,
      // Explicitly disable Qwen3/3.5 thinking tokens to prevent runaway reasoning latency
      extra_body: { enable_thinking: false },
    });

    if (cancelRequested) {
      post({ type: 'GENERATE_ERROR', requestId, error: '생성이 취소되었습니다.', cancelled: true });
      return;
    }

    const rawText = reply.choices?.[0]?.message?.content ?? '';
    // Strip any stray <think>...</think> blocks defensively
    const cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    const completionTokens = reply.usage?.completion_tokens ?? 0;
    const tokensPerSec =
      completionTokens > 0 ? Number((completionTokens / (latencyMs / 1000)).toFixed(1)) : undefined;

    post({
      type: 'GENERATE_RESULT',
      requestId,
      text: cleaned,
      latencyMs,
      tokensPerSec,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (cancelRequested) {
      post({ type: 'GENERATE_ERROR', requestId, error: '생성이 취소되었습니다.', cancelled: true });
      return;
    }
    // F11: If GPU device lost, external instance lost, or OOM during inference, unload cleanly & notify UI
    const isDeviceLost = /device\s*lost|instance\s*reference\s*no\s*longer\s*exists|memory|oom|gpu/i.test(msg);
    if (isDeviceLost) {
      await unloadCurrentEngine();
      post({
        type: 'PROGRESS',
        progress: {
          status: 'fallback',
          progress: 0,
          message: 'GPU 메모리 부족 또는 장치 손실로 로컬 AI가 중단되어 빠른 대화 모드로 전환했습니다.',
          activeModelId: null,
          errorDetail: msg,
        },
      });
    }
    post({ type: 'GENERATE_ERROR', requestId, error: msg, deviceLost: isDeviceLost });
  }
}

self.onmessage = (event: MessageEvent<LLMWorkerRequest>) => {
  const msg = event.data;
  if (msg.type === 'LOAD_MODEL') {
    void handleLoadModel(msg.modelId);
  } else if (msg.type === 'UNLOAD_MODEL') {
    void unloadCurrentEngine().then(() => {
      post({
        type: 'PROGRESS',
        progress: {
          status: 'uninstalled',
          progress: 0,
          message: '모델이 해제되었습니다.',
          activeModelId: null,
        },
      });
      post({ type: 'UNLOAD_DONE' });
    });
  } else if (msg.type === 'CLEAR_CACHE') {
    void unloadCurrentEngine()
      .then(() => deleteModelAllInfoInCache(msg.modelId))
      .catch(() => undefined)
      .finally(() => {
        post({ type: 'CACHE_CLEARED', modelId: msg.modelId });
      });
  } else if (msg.type === 'CANCEL_GENERATION') {
    cancelRequested = true;
    try {
      engine?.interruptGenerate();
    } catch {
      // ignore
    }
  } else if (msg.type === 'GENERATE_JSON') {
    void handleGenerate(
      msg.requestId,
      msg.systemPrompt,
      msg.userPrompt,
      msg.maxTokens,
      msg.temperature,
      msg.topP
    );
  }
};
