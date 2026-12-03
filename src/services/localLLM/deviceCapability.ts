import type { WebGPUCapabilityReport } from '../../types/localLLM';

interface MinimalGPUAdapter {
  features?: Set<string>;
  limits?: { maxBufferSize?: number };
  requestDevice?: () => Promise<{ destroy?: () => void } | null>;
}

interface MinimalNavigatorGPU {
  requestAdapter?: () => Promise<MinimalGPUAdapter | null>;
}

/**
 * Verifies real WebGPU capability beyond mere `navigator.gpu` existence:
 * checks adapter acquisition, device creation, shader-f16 feature, buffer size,
 * and mobile/memory hints.
 */
export async function detectWebGPUCapability(): Promise<WebGPUCapabilityReport> {
  const isMobile =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const deviceMemoryGB =
    typeof navigator !== 'undefined' && 'deviceMemory' in navigator
      ? Number((navigator as { deviceMemory?: number }).deviceMemory ?? 0) || null
      : null;

  let storageQuotaMB: number | null = null;
  let storageAvailableMB: number | null = null;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === 'number') {
        storageQuotaMB = Math.round(est.quota / (1024 * 1024));
        const used = typeof est.usage === 'number' ? est.usage : 0;
        storageAvailableMB = Math.max(0, Math.round((est.quota - used) / (1024 * 1024)));
      }
    }
  } catch {
    // Storage estimation unavailable in private/restricted browser context
  }

  const gpu =
    typeof navigator !== 'undefined'
      ? ((navigator as unknown as { gpu?: MinimalNavigatorGPU }).gpu ?? null)
      : null;

  if (!gpu || typeof gpu.requestAdapter !== 'function') {
    return {
      hasNavigatorGpu: false,
      adapterAvailable: false,
      deviceAvailable: false,
      shaderF16: false,
      maxBufferSizeMB: null,
      deviceMemoryGB,
      storageQuotaMB,
      storageAvailableMB,
      isMobile,
      supported: false,
      reason:
        '현재 브라우저는 WebGPU를 지원하지 않습니다. 빠른 대화 모드(Phase 4)를 바로 이용하실 수 있습니다.',
    };
  }

  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) {
      return {
        hasNavigatorGpu: true,
        adapterAvailable: false,
        deviceAvailable: false,
        shaderF16: false,
        maxBufferSizeMB: null,
        deviceMemoryGB,
        isMobile,
        supported: false,
        reason: '사용 가능한 WebGPU 그래픽 어댑터를 찾지 못했습니다.',
      };
    }

    const shaderF16 = Boolean(adapter.features?.has('shader-f16'));
    const maxBufferSizeMB = adapter.limits?.maxBufferSize
      ? Math.round(adapter.limits.maxBufferSize / (1024 * 1024))
      : null;

    let deviceAvailable = false;
    try {
      const device = await adapter.requestDevice?.();
      if (device) {
        deviceAvailable = true;
        device.destroy?.();
      }
    } catch {
      deviceAvailable = false;
    }

    if (!deviceAvailable) {
      return {
        hasNavigatorGpu: true,
        adapterAvailable: true,
        deviceAvailable: false,
        shaderF16,
        maxBufferSizeMB,
        deviceMemoryGB,
        isMobile,
        supported: false,
        reason: 'WebGPU 디바이스 초기화에 실패했습니다. 빠른 대화 모드로 동작합니다.',
      };
    }

    return {
      hasNavigatorGpu: true,
      adapterAvailable: true,
      deviceAvailable: true,
      shaderF16,
      maxBufferSizeMB,
      deviceMemoryGB,
      storageQuotaMB,
      storageAvailableMB,
      isMobile,
      supported: true,
      reason: shaderF16
        ? 'WebGPU(shader-f16) 실행 가능'
        : 'WebGPU(FP32 호환) 실행 가능',
    };
  } catch (err) {
    return {
      hasNavigatorGpu: true,
      adapterAvailable: false,
      deviceAvailable: false,
      shaderF16: false,
      maxBufferSizeMB: null,
      deviceMemoryGB,
      storageQuotaMB,
      storageAvailableMB,
      isMobile,
      supported: false,
      reason: `WebGPU 확인 중 오류: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
