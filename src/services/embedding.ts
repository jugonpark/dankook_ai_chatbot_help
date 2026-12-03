import { pipeline, env } from '@huggingface/transformers';
import type { ModelProgress } from '../types/regulation';

export const DEFAULT_MODEL_ID = 'Xenova/multilingual-e5-small';
export const DEFAULT_DTYPE = 'q8';
export const QUERY_PREFIX = 'query: ';

// Configure Transformers.js for clean browser caching (Cache API / IndexedDB via browser cache)
env.allowLocalModels = false;
env.useBrowserCache = true;

type ExtractorFn = (
  input: string | string[],
  options: { pooling: 'mean'; normalize: boolean }
) => Promise<{ data: Float32Array }>;

export class BrowserEmbeddingService {
  private extractor: ExtractorFn | null = null;
  private loadingPromise: Promise<void> | null = null;
  private backend: 'webgpu' | 'wasm' | 'none' = 'none';

  public isReady(): boolean {
    return this.extractor !== null;
  }

  public getBackend(): 'webgpu' | 'wasm' | 'none' {
    return this.backend;
  }

  public async load(
    modelId = DEFAULT_MODEL_ID,
    dtype = DEFAULT_DTYPE,
    onProgress?: (progress: ModelProgress) => void
  ): Promise<void> {
    if (this.extractor) return;
    if (this.loadingPromise) return this.loadingPromise;

    this.loadingPromise = (async () => {
      onProgress?.({
        state: 'loading',
        progress: 5,
        message: 'AI 의미 검색 모델(multilingual-e5-small)을 준비하는 중…',
      });

      const progressCallback = (info: { status?: string; progress?: number; file?: string }) => {
        if (info.status === 'progress' && typeof info.progress === 'number') {
          onProgress?.({
            state: 'loading',
            progress: Math.min(95, Math.max(5, Math.round(info.progress))),
            message: `AI 모델 다운로드 중 (${Math.round(info.progress)}%)…`,
          });
        } else if (info.status === 'ready') {
          onProgress?.({
            state: 'ready',
            progress: 100,
            message: 'AI 의미 검색 모델 준비 완료',
            backend: this.backend,
          });
        }
      };

      // Try WebGPU if available, otherwise fall back cleanly to WASM (CPU)
      const hasWebGPU =
        typeof navigator !== 'undefined' && 'gpu' in navigator && Boolean((navigator as { gpu?: unknown }).gpu);

      if (hasWebGPU) {
        try {
          this.backend = 'webgpu';
          this.extractor = (await pipeline('feature-extraction', modelId, {
            dtype: dtype as 'q8',
            device: 'webgpu',
            progress_callback: progressCallback,
          })) as unknown as ExtractorFn;
          onProgress?.({
            state: 'ready',
            progress: 100,
            message: 'AI 의미 검색 준비 완료 (WebGPU 가속)',
            backend: 'webgpu',
          });
          return;
        } catch {
          // Fall back to WASM silently
        }
      }

      this.backend = 'wasm';
      this.extractor = (await pipeline('feature-extraction', modelId, {
        dtype: dtype as 'q8',
        device: 'wasm',
        progress_callback: progressCallback,
      })) as unknown as ExtractorFn;

      onProgress?.({
        state: 'ready',
        progress: 100,
        message: 'AI 의미 검색 준비 완료 (WASM)',
        backend: 'wasm',
      });
    })();

    try {
      await this.loadingPromise;
    } catch (err) {
      this.loadingPromise = null;
      this.extractor = null;
      this.backend = 'none';
      onProgress?.({
        state: 'error',
        progress: 0,
        message: 'AI 모델 로드 실패 — 키워드·유의어 검색 모드로 자동 전환되었습니다.',
        backend: 'none',
      });
      throw err;
    }
  }

  public async embedQuery(query: string, prefix = QUERY_PREFIX): Promise<Float32Array> {
    if (!this.extractor) {
      throw new Error('Embedding model is not loaded');
    }
    const output = await this.extractor(`${prefix}${query.trim()}`, {
      pooling: 'mean',
      normalize: true,
    });
    return new Float32Array(output.data);
  }
}
