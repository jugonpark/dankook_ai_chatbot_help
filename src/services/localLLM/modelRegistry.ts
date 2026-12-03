import type { AIMode, LocalModelSpec } from '../../types/localLLM';

/**
 * Officially verified MLC model specs inspected directly from
 * @mlc-ai/web-llm prebuiltAppConfig.model_list (173 models).
 */
export const LOCAL_MODEL_REGISTRY: LocalModelSpec[] = [
  {
    id: 'Qwen3.5-0.8B-q4f16_1-MLC',
    displayName: 'Qwen3.5 0.8B (경량 기본)',
    mode: 'local-ai',
    family: 'Qwen3.5',
    license: 'Apache-2.0',
    estimatedDownloadMB: 550,
    vramRequiredMB: 1630,
    contextWindowSize: 4096,
    experimental: false,
    recommendedForMobile: false,
    description:
      '복합 질문 분석과 공식 학칙 근거 기반 자연어 설명에 최적화된 경량 브라우저 모델 (WebGPU shader-f16 권장).',
    modelUrl: 'https://huggingface.co/mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC',
  },
  {
    id: 'Qwen3.5-0.8B-q4f32_1-MLC',
    displayName: 'Qwen3.5 0.8B (FP32 호환)',
    mode: 'local-ai',
    family: 'Qwen3.5',
    license: 'Apache-2.0',
    estimatedDownloadMB: 650,
    vramRequiredMB: 1895,
    contextWindowSize: 4096,
    experimental: false,
    recommendedForMobile: false,
    description: 'shader-f16을 지원하지 않는 일부 WebGPU 기기용 호환 모델.',
    modelUrl: 'https://huggingface.co/mlc-ai/Qwen3.5-0.8B-q4f32_1-MLC',
  },
  {
    id: 'Qwen3.5-2B-q4f16_1-MLC',
    displayName: 'Qwen3.5 2B (고급 실험)',
    mode: 'advanced-ai',
    family: 'Qwen3.5',
    license: 'Apache-2.0',
    estimatedDownloadMB: 1300,
    vramRequiredMB: 2246,
    contextWindowSize: 4096,
    experimental: true,
    recommendedForMobile: false,
    description:
      '고성능 데스크톱 GPU 대상 다중 조건·복수 조항 설명용 실험 모델 (다운로드 약 1.3GB, VRAM 2.3GB 이상 권장).',
    modelUrl: 'https://huggingface.co/mlc-ai/Qwen3.5-2B-q4f16_1-MLC',
  },
];

export function getModelForMode(mode: AIMode, shaderF16 = true): LocalModelSpec | null {
  if (mode === 'fast') return null;
  if (mode === 'local-ai') {
    const preferredId = shaderF16 ? 'Qwen3.5-0.8B-q4f16_1-MLC' : 'Qwen3.5-0.8B-q4f32_1-MLC';
    return LOCAL_MODEL_REGISTRY.find((m) => m.id === preferredId) ?? LOCAL_MODEL_REGISTRY[0];
  }
  return LOCAL_MODEL_REGISTRY.find((m) => m.id === 'Qwen3.5-2B-q4f16_1-MLC') ?? null;
}

export function getModelById(modelId: string): LocalModelSpec | undefined {
  return LOCAL_MODEL_REGISTRY.find((m) => m.id === modelId);
}
