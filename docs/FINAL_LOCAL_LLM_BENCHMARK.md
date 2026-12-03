# DKU Rule Finder — Final Local LLM Benchmark & Verification Guide (Phase 7)

작성일: 2026-12-03

---

## 1. 검증 현황 (실측 완료 vs 실GPU 미검증 항목의 엄격한 분리)

| 평가 영역 | 실행 주체 | 상태 | 실측 결과 요약 |
| --- | --- | --- | --- |
| **빠른 대화 모드 (Phase 4 + Phase 5.8 + Phase 6 Rule Agent)** | Vitest / 로컬 ONNX (`multilingual-e5-small`) | **자동 실측 완료** | 개발 100문항 Top-1 **95%** / Top-3 **98%**, 블라인드 52문항 Top-1 **90.38%** / Top-3 **100%**, Agent Task Completion **100%** |
| **Local LLM 검증기·스타일 필터·1회 재시도·폴백 로직** | Vitest Mock LLM (`tests/localLLM.test.ts`, `tests/answerQuality.test.ts`) | **단위 검증 완료** | `FACT-1` 노출 차단, 역할 자기소개 차단, `학칙`/`시행세칙` 혼동 차단, 수치 변조 시 즉시 폴백 |
| **실제 WebGPU `Qwen3.5-0.8B-q4f16_1-MLC` 추론** | Chrome/Edge 실GPU | **미검증 (수동 실행 필요)** | TTFT, Tokens/sec, 실제 LLM 호출률, 폴백률, 한국어 자연스러움은 추정치 미기재 |
| **실제 WebGPU `Qwen3.5-2B-q4f16_1-MLC` 추론** | Chrome/Edge 실GPU | **미검증 (수동 실행 필요)** | 상동 |
| **LLM 기반 Agent 계획 생성 vs 규칙 기반 Agent** | 코드 구조 | **구분 구현 완료** | 기본 실행은 결정론적 `rule_planner` 사용; 선택적 `proposedPlan` 전달 시 `validateProposedPlan`이 allowlist+Zod 검증 후 통과 시에만 실행(실패 시 규칙 계획 폴백) |

---

## 2. 사용자 실GPU 수동 검증 절차 (`BrowserEvalLabModal`)

1. WebGPU 지원 Chrome/Edge(데스크톱 권장)에서 서비스에 접속합니다.
2. 상단 **AI 설정** 모달을 열어 **빠른 대화** → **로컬 AI 기본 (`Qwen3.5-0.8B`)** → **로컬 AI 고품질 (`Qwen3.5-2B`)** 순서로 모드를 전환합니다.
3. 각 모드 로드 완료 후 **상세 기술 정보 및 캐시 관리 → `실제 모델 비교 평가 실행 (100문항)`**을 클릭하고 **핵심 10문항** 또는 **확장 20문항**으로 실행합니다.
4. 화면에 실시간 집계되는 **답변 유형(로컬 AI / Phase 4 템플릿 / 폴백), 검증 통과 여부, 폴백 사유, 검색 근거 적중, 응답시간**을 확인하고 **JSON 내보내기 (로컬 저장)**로 결과를 비교 보관합니다.
5. **집계 원칙**: Local LLM 모드를 켰더라도 템플릿/폴백으로 응답한 문항은 `answerType: 'fallback_template'` 또는 `'phase4_template'`으로 자동 분리되어 생성형 AI 응답으로 오집계되지 않습니다.
