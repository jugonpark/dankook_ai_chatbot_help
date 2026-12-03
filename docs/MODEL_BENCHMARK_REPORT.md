# MODEL BENCHMARK REPORT — WebLLM 지원 모델 및 성능 검토

## 1. `@mlc-ai/web-llm` 공식 지원 모델 실측 스펙 (`prebuiltAppConfig.model_list`)

설치된 `@mlc-ai/web-llm` 패키지에서 직접 조회한 173개 프리빌트 모델 중 주요 Qwen 후보의 실제 메타데이터입니다:

| 모델 ID | 라이선스 | `vram_required_MB` | `low_resource_required` | 추정 다운로드 | 적용 모드 |
| --- | --- | ---: | --- | ---: | --- |
| **`Qwen3.5-0.8B-q4f16_1-MLC`** | Apache-2.0 | **1,629.49 MB** | `true` | ~550 MB | **자연스러운 AI 대화 (기본)** |
| `Qwen3.5-0.8B-q4f32_1-MLC` | Apache-2.0 | 1,894.19 MB | `true` | ~650 MB | `shader-f16` 미지원 WebGPU 대체 |
| **`Qwen3.5-2B-q4f16_1-MLC`** | Apache-2.0 | **2,245.44 MB** | `false` | ~1,300 MB | **고급 AI 대화 (실험)** |
| `Qwen3-0.6B-q4f16_1-MLC` | Apache-2.0 | 1,403.34 MB | `true` | ~450 MB | 비교 후보 |
| `Qwen3-1.7B-q4f16_1-MLC` | Apache-2.0 | 2,036.66 MB | `true` | ~1,100 MB | 비교 후보 |

## 2. 처리 단계별 지연시간 분리 기준
- **Phase 4 Lexical + DST (실측)**: 평균 **1.14 ms** (`data/reports/conversation_evaluation_report.json`)
- **Phase 1–4 Hybrid (`multilingual-e5-small` q8 ONNX + RRF, 실측)**: 평균 **8.09 ms** (P95 **14.45 ms**)
- **Phase 5 Local LLM (`Qwen3.5-0.8B` / `2B` 실제 브라우저 WebGPU 추론)**:
  - **미측정 (투명 기록)**: 현재 작업 환경에서 로컬 Chrome 원격 디버깅(`DevToolsActivePort`)이 비활성화되어 있어 실제 GPU에서의 최초 다운로드 시간, TTFT, Tokens/sec, VRAM 실측치는 아직 측정되지 않았습니다.
  - 사용자가 Chrome(WebGPU 지원)에서 http://localhost:5173/ 접속 → 상단 `[빠른 대화]` 클릭 → `[자연스러운 AI 대화]` 동의 및 다운로드 후, `llm.worker.ts`가 `loadTimeMs`, `latencyMs`, `tokensPerSec`를 자동 측정합니다.
