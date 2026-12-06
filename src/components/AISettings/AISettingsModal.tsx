import { useState } from 'react';
import { AlertTriangle, Cpu, Download, ShieldCheck, Trash2, X } from 'lucide-react';
import { getModelForMode, LOCAL_MODEL_REGISTRY } from '../../services/localLLM/modelRegistry';
import {
  AI_MODE_LABELS,
  LLM_STATUS_LABELS,
  type AIMode,
  type LocalLLMProgress,
  type WebGPUCapabilityReport,
} from '../../types/localLLM';

interface AISettingsModalProps {
  open: boolean;
  aiMode: AIMode;
  capability: WebGPUCapabilityReport | null;
  progress: LocalLLMProgress;
  onClose: () => void;
  onConfirmEnableMode: (mode: AIMode) => void;
  onUnloadModel: () => void;
  onClearCache: (modelId: string) => void;
  onCancelGeneration: () => void;
  onOpenEvalLab?: () => void;
}

export function AISettingsModal({
  open,
  aiMode,
  capability,
  progress,
  onClose,
  onConfirmEnableMode,
  onUnloadModel,
  onClearCache,
  onCancelGeneration,
  onOpenEvalLab,
}: AISettingsModalProps) {
  const [pendingConsentMode, setPendingConsentMode] = useState<Exclude<AIMode, 'fast'> | null>(
    null
  );
  const [showTechDetails, setShowTechDetails] = useState(false);

  if (!open) return null;

  const webgpuSupported = Boolean(capability?.supported);
  const pendingSpec = pendingConsentMode
    ? getModelForMode(pendingConsentMode, capability?.shaderF16 ?? true)
    : null;

  const handleSelectMode = (mode: AIMode) => {
    if (mode === 'fast') {
      setPendingConsentMode(null);
      onConfirmEnableMode('fast');
      return;
    }
    if (!webgpuSupported) return;
    // Always request explicit user consent before downloading any local LLM
    if (progress.activeModelId === getModelForMode(mode, capability?.shaderF16 ?? true)?.id) {
      onConfirmEnableMode(mode);
    } else {
      setPendingConsentMode(mode);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#172033]/40 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="AI 대화 모드 및 로컬 AI 설정"
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#e2e8f0] pb-3.5">
          <div>
            <h2 className="flex items-center gap-2 text-[18px] font-bold text-[#102e60]">
              <Cpu className="h-5 w-5" />
              AI 대화 모드 설정
            </h2>
            <p className="mt-0.5 text-[13px] text-[#64748b]">
              모든 AI 처리는 외부 서버 전송 없이 내 브라우저에서만 실행됩니다.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#64748b] hover:bg-[#f5f7fa]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {/* Current Status Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f5f7fa] px-4 py-3 text-[13px]">
            <div>
              <span className="font-semibold text-[#102e60]">
                상태: {LLM_STATUS_LABELS[progress.status]}
              </span>
              <p className="text-[12px] text-[#64748b]">{progress.message}</p>
            </div>
            {(progress.status === 'downloading' || progress.status === 'initializing') && (
              <span className="font-mono text-[13px] font-bold text-[#2563eb]">
                {progress.progress}%
              </span>
            )}
          </div>

          {(progress.status === 'downloading' || progress.status === 'initializing') && (
            <div className="space-y-2">
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full bg-[#2563eb] transition-all duration-300"
                  style={{ width: `${progress.progress}%` }}
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onUnloadModel}
                  className="text-[12px] font-semibold text-rose-600 hover:underline"
                >
                  다운로드 중단 및 빠른 대화 유지
                </button>
              </div>
            </div>
          )}

          {/* Mode Cards */}
          <div className="space-y-2.5">
            {(['fast', 'local-ai', 'advanced-ai'] as const).map((mode) => {
              const info = AI_MODE_LABELS[mode];
              const active = aiMode === mode;
              const disabled = mode !== 'fast' && !webgpuSupported;
              const spec = getModelForMode(mode, capability?.shaderF16 ?? true);

              return (
                <button
                  key={mode}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleSelectMode(mode)}
                  className={`w-full rounded-xl border p-3.5 text-left transition ${
                    active
                      ? 'border-[#102e60] bg-[#eef4ff]/70'
                      : disabled
                        ? 'cursor-not-allowed border-[#e2e8f0] bg-slate-50 opacity-60'
                        : 'border-[#e2e8f0] bg-white hover:border-[#2563eb]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[15px] font-bold text-[#102e60]">{info.label}</span>
                    {mode === 'fast' ? (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        기본 권장
                      </span>
                    ) : spec ? (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-[#64748b]">
                        약 {spec.estimatedDownloadMB}MB
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-[13px] text-[#475569]">{info.shortDesc}</p>
                </button>
              );
            })}
          </div>

          {/* WebGPU Unsupported Notice */}
          {capability && !capability.supported && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-[13px] text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <p className="font-semibold">현재 기기/브라우저에서는 로컬 AI 모델을 실행할 수 없습니다.</p>
                <p className="mt-0.5 text-[12px]">{capability.reason}</p>
              </div>
            </div>
          )}

          {/* Explicit Download Consent Confirmation */}
          {pendingConsentMode && pendingSpec && (
            <div className="space-y-3 rounded-xl border border-[#2563eb] bg-[#eef4ff] p-4 text-[13px]">
              <div className="flex items-center gap-1.5 font-bold text-[#102e60]">
                <Download className="h-4 w-4" />
                로컬 AI 모델 다운로드 동의
              </div>
              <ul className="list-disc space-y-1 pl-4 text-[#172033]">
                <li>
                  모델: <strong>{pendingSpec.displayName}</strong> (<code>{pendingSpec.id}</code>,{' '}
                  {pendingSpec.license})
                </li>
                <li>
                  예상 다운로드 용량: <strong>약 {pendingSpec.estimatedDownloadMB}MB</strong> (최초
                  1회 다운로드 후 브라우저 캐시 저장, 권장 VRAM {pendingSpec.vramRequiredMB}MB)
                </li>
                <li>
                  브라우저 캐시를 삭제하거나 저장 공간이 부족하면 모델이 다시 다운로드될 수 있습니다.
                </li>
                <li>
                  다운로드 중에도 <strong>빠른 대화</strong>로 학칙 검색을 바로 이용할 수 있습니다.
                </li>
              </ul>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingConsentMode(null)}
                  className="min-h-[38px] rounded-lg border border-[#cbd5e1] bg-white px-3.5 py-1.5 font-semibold text-[#475569]"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = pendingConsentMode;
                    setPendingConsentMode(null);
                    onConfirmEnableMode(target);
                  }}
                  className="min-h-[38px] rounded-lg bg-[#102e60] px-4 py-1.5 font-semibold text-white hover:bg-[#0b2247]"
                >
                  동의하고 다운로드 시작
                </button>
              </div>
            </div>
          )}

          {/* Privacy Guarantee */}
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-[12px] text-emerald-900">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              외부 AI API를 사용하지 않으며, 로컬 AI가 생성한 설명은 10항목 근거 검증기를 통과한
              경우에만 표시됩니다. 검증 실패 시 즉시 공식 검수 답변으로 전환됩니다.
            </span>
          </div>

          {/* Technical Details & Cache Management */}
          <div className="border-t border-[#e2e8f0] pt-3">
            <button
              type="button"
              onClick={() => setShowTechDetails((v) => !v)}
              className="text-[12px] font-semibold text-[#64748b] hover:text-[#102e60]"
            >
              {showTechDetails ? '상세 기술 정보 접기' : '상세 기술 정보 및 캐시 관리'}
            </button>
            {showTechDetails && (
              <div className="mt-2.5 space-y-2 rounded-xl bg-[#f5f7fa] p-3 text-[12px] text-[#475569]">
                <p>WebGPU 상태: {capability?.reason ?? '확인 중…'}</p>
                <p>활성 모델 ID: {progress.activeModelId ?? '없음 (Fast Mode)'}</p>
                {progress.errorDetail && (
                  <p className="break-all text-rose-700">진단 오류 로그: {progress.errorDetail}</p>
                )}
                {capability?.storageAvailableMB != null && (
                  <p>
                    브라우저 가용 저장공간(추정): 약 {capability.storageAvailableMB.toLocaleString()}
                    MB / 전체 {capability.storageQuotaMB?.toLocaleString() ?? '?'}MB
                  </p>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  {progress.activeModelId && (
                    <button
                      type="button"
                      onClick={onUnloadModel}
                      className="rounded-lg border border-[#cbd5e1] bg-white px-2.5 py-1 font-semibold text-[#172033]"
                    >
                      메모리에서 모델 해제
                    </button>
                  )}
                  {progress.status === 'generating' && (
                    <button
                      type="button"
                      onClick={onCancelGeneration}
                      className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 font-semibold text-amber-900"
                    >
                      생성 취소
                    </button>
                  )}
                  {LOCAL_MODEL_REGISTRY.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onClearCache(m.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 font-medium text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      {m.displayName} 캐시 삭제
                    </button>
                  ))}
                  {onOpenEvalLab && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenEvalLab();
                      }}
                      className="rounded-lg border border-[#102e60] bg-[#eef4ff] px-2.5 py-1 font-semibold text-[#102e60] hover:bg-[#dbeafe]"
                    >
                      실제 모델 비교 평가 실행 (100문항)
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
