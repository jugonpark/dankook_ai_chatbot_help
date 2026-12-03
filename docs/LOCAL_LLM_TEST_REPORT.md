# LOCAL LLM TEST REPORT — Phase 5 검증 및 회귀 테스트 보고서

- **테스트 일시**: 2026-12-03
- **Mock 테스트 vs 실제 WebGPU 추론 구분**: 아래 자동 테스트는 `@mlc-ai/web-llm`의 실제 `prebuiltAppConfig` 검증 및 **Mock LLM 생성기**를 이용한 스키마·근거 검증기·폴백·라우터 검증 결과입니다. 실제 브라우저 WebGPU 실기기 추론 벤치마크는 사용자 Chrome 환경에서 실행이 필요합니다.

---

## 1. 전체 테스트 스위트 실행 결과

| 테스트 스위트 | 테스트 수 | 결과 | 비고 |
| --- | ---: | --- | --- |
| `tests/test_data_pipeline.py` (Pytest) | 3 | **PASSED** | Phase 1 공식 PDF 4종 데이터 무결성 |
| `tests/searchEngine.test.ts` (Vitest) | 8 | **PASSED** | Phase 1 Lexical · Semantic · RRF · ResponseBuilder 회귀 0건 |
| `tests/phase2.test.ts` (Vitest) | 7 | **PASSED** | Phase 2 학점 시뮬레이터 · 대학생활 검색 · ICS 회귀 0건 |
| `tests/conversationEngine.test.ts` (Vitest) | 2 (30 시나리오/90턴) | **PASSED** | Phase 4 다중 턴 대화 엔진 회귀 0건 |
| `tests/localLLM.test.ts` (Vitest) | 6 | **PASSED** | WebLLM 모델 레지스트리, Zod, 10항목 EvidenceValidator, HybridRouter, Mock Grounded/Fallback |
| `tsc -b && vite build` | — | **PASSED** | 프로덕션 정적 번들 빌드 완료 |

## 2. Phase 5 안전성 검증 항목 (`tests/localLLM.test.ts`)
- `@mlc-ai/web-llm` `prebuiltAppConfig.model_list` 내 `Qwen3.5-0.8B-q4f16_1-MLC`, `Qwen3.5-0.8B-q4f32_1-MLC`, `Qwen3.5-2B-q4f16_1-MLC` 실제 등록 확인.
- 환각 수치(`12학점`), 존재하지 않는 조항(`제99조`), 학부/대학원 혼입, 삭제 조항, 임의 마감일, 프롬프트 인젝션 문구, GPU OOM 런타임 오류 발생 시 **100% 차단 및 Phase 4 검수 답변으로 안전 폴백** 확인.
- 복합·적대적 평가 질문 12종(`data/evaluation/phase5_complex_queries.json`) 구축 완료.
