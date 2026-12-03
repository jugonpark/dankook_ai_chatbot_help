# PHASE5 PLAN — On-device Local LLM (`@mlc-ai/web-llm`) & Grounded Conversational AI

> **작성일**: 2026-12-03  
> **Phase 4 복구 커밋**: `3469d53` (`Checkpoint: Phase 4 Contextual Conversation Engine complete before Phase 5`)  
> **핵심 원칙**: **LLM은 언어 이해·표현을 담당하고, 기존 검색 엔진·검수 지식 데이터는 사실과 근거를 담당한다.**

---

## 1. Phase 4 기준선 재현 확인
- `pytest tests/test_data_pipeline.py`: **3 / 3 PASSED**
- `vitest run` (`searchEngine`, `phase2`, `conversationEngine`): **17 / 17 PASSED**
- 30개 다중 턴 시나리오(90턴): Policy/Intent **100%**, Topic **98.33%**, Contextual Retrieval Top-1 **92.42%** / Top-3 **100%**, Contamination **0%**, Out-of-Scope **100%**.

---

## 2. `@mlc-ai/web-llm` 공식 지원 모델 실측 검증 (`prebuiltAppConfig.model_list`)

설치된 `@mlc-ai/web-llm` 패키지의 `prebuiltAppConfig.model_list`(총 173개)를 직접 검사한 결과, 목표 모델이 모두 공식 포함되어 있음을 확인했습니다:

| 역할 | 모델 ID (`prebuiltAppConfig`) | 라이선스 | 권장 VRAM | `low_resource_required` | 추정 다운로드 | 호스팅 출처 |
| --- | --- | --- | ---: | --- | ---: | --- |
| **기본 Local AI (`local-ai`)** | `Qwen3.5-0.8B-q4f16_1-MLC` | Apache 2.0 | 1,629.49 MB | `true` | ~550 MB | Hugging Face (`mlc-ai`) |
| **Shader-f16 미지원 대체** | `Qwen3.5-0.8B-q4f32_1-MLC` | Apache 2.0 | 1,894.19 MB | `true` | ~650 MB | Hugging Face (`mlc-ai`) |
| **고급 AI (`advanced-ai`, 실험)** | `Qwen3.5-2B-q4f16_1-MLC` | Apache 2.0 | 2,245.44 MB | `false` | ~1,300 MB | Hugging Face (`mlc-ai`) |
| 비교 후보 | `Qwen3-0.6B-q4f16_1-MLC` | Apache 2.0 | 1,403.34 MB | `true` | ~450 MB | Hugging Face (`mlc-ai`) |
| 비교 후보 | `Qwen3-1.7B-q4f16_1-MLC` | Apache 2.0 | 2,036.66 MB | `true` | ~1,100 MB | Hugging Face (`mlc-ai`) |

---

## 3. 아키텍처 및 안전 장치 설계

1. **이중 Worker 분리**:
   - `src/workers/search.worker.ts`: 기존 Phase 1~4 검색·임베딩(`multilingual-e5-small`)·Conversation Engine 전담.
   - `src/workers/llm.worker.ts`: `@mlc-ai/web-llm` (`CreateMLCEngine`) 전용 생성형 AI Worker — 모델 로드/언로드, 진행률 스트리밍, `interruptGenerate()` 취소, GPU Device Lost / OOM 에러 격리.
2. **3가지 AI 모드**:
   - **빠른 대화 (`fast`, 기본값)**: Phase 4 Conversation Engine 단독 실행 (추가 다운로드 없음, 모든 기기 지원).
   - **자연스러운 AI 대화 (`local-ai`)**: 사용자 명시적 동의 후 `Qwen3.5-0.8B-q4f16_1-MLC` 다운로드·초기화, 복합 질문 보조 및 근거 기반 자연어 설명 제공.
   - **고급 AI 대화 (`advanced-ai`, 실험)**: 기본 0.8B 모델 검증 및 고성능 WebGPU 기기(충분한 VRAM)에서만 선택 가능한 `Qwen3.5-2B-q4f16_1-MLC`.
3. **2계층 안전 응답(Verified Fact Layer + Conversational Layer)**:
   - 학칙 수치·조건·예외·조항 번호·개정일·공식 URL·계산 결과는 기존 검색/도구 엔진이 직접 렌더링.
   - Local LLM은 Zod 스키마 검증(`outputSchemas.ts`) + **10항목 근거 검증기(`evidenceValidator.ts`)**를 통과한 자연어 설명만 보조 표시하며, 1건이라도 위반하거나 실패하면 즉시 Phase 4 검수 답변으로 폴백합니다.
4. **Stale Request 방지**:
   - 요청마다 단조 증가 `requestToken` 및 `conversationId`를 검증하여, 모델 전환·새 대화·범위 변경 중 도착한 이전 응답을 폐기합니다.
