# LOCAL LLM ARCHITECTURE — Phase 5 On-device WebLLM 아키텍처

## 1. 이중 Web Worker 및 2계층 응답 구조

```mermaid
flowchart TD
  UI["React UI + AISettingsModal<br/>(빠른 대화 / 자연스러운 AI 대화 / 고급 AI 대화)"] --> STALE["Stale Request Token Guard"]
  STALE --> SW["search.worker.ts<br/>Phase 1-4 Hybrid Search + ConversationEngine"]
  SW --> VERIFIED["Verified Fact Layer<br/>공식 조항 · 수치 · 조건 · 예외 · 개정일 · URL"]
  VERIFIED --> RT["hybridRouter.ts<br/>단순/정확조항/계산/거절 -> 즉시 반환<br/>복합/맥락형 + 모델 Ready -> Local LLM 보조"]
  RT -->|로컬 AI 경로| CTX["contextBuilder.ts<br/>토큰 예산(≤3200자) · 예외 잘림 시 중단"]
  CTX --> LW["llm.worker.ts (@mlc-ai/web-llm)<br/>Qwen3.5-0.8B / 2B (Non-thinking, WebGPU)"]
  LW --> ZOD["outputSchemas.ts (Zod JSON 검증)"]
  ZOD --> VAL["evidenceValidator.ts (10항목 근거 검증)"]
  VAL -->|통과| OUT["Verified Fact Layer + 검증된 자연어 설명"]
  VAL -->|위반/오류| FALLBACK["Phase 4 검수 답변 즉시 폴백 (외부 API 없음)"]
```

## 2. 핵심 모듈 (`src/services/localLLM/`)
- `modelRegistry.ts`: `@mlc-ai/web-llm` `prebuiltAppConfig.model_list`에서 직접 검증한 `Qwen3.5-0.8B-q4f16_1-MLC`, `Qwen3.5-0.8B-q4f32_1-MLC`, `Qwen3.5-2B-q4f16_1-MLC` 메타데이터.
- `deviceCapability.ts`: `navigator.gpu` 존재 여부, `requestAdapter()`, `requestDevice()`, `shader-f16`, `maxBufferSizeMB`, `deviceMemory` 및 모바일 여부를 종합 판정.
- `llm.worker.ts`: 전용 WebLLM Worker (`CreateMLCEngine`, `enable_thinking: false`, `<think>` 방어적 제거, `interruptGenerate()` 취소, `unload()` 안전한 VRAM 해제, `deleteModelAllInfoInCache()`, GPU Device Lost / OOM 자동 폴백).
- `contextBuilder.ts`, `promptTemplates.ts`, `outputSchemas.ts`, `evidenceValidator.ts`, `hybridRouter.ts`, `groundedGenerator.ts`: 2계층 근거 한정 생성 파이프라인.
- `useLocalLLM.ts` & `AISettingsModal.tsx`: 명시적 사용자 동의 기반 다운로드, 진행률 표시, 취소/해제/캐시 삭제 UI.
