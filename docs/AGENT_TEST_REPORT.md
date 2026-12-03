# DKU Rule Finder Phase 6 — On-device AI Agent Test Report

작성일: 2026-12-03  
테스트 파일: `tests/agentOrchestrator.test.ts`  
원본 평가 JSON: `data/reports/agent_evaluation_report.json`

---

## 1. 평가 구분 (Fast Mode 규칙 계획 vs Local LLM 실제 추론)

| 평가 모드 | 상태 | 설명 |
| --- | --- | --- |
| **Fast Mode Agent (`rule_planner` + 결정론적 Tool Executor)** | **자동 실측 완료 (16개 시나리오 / 전 항목 통과)** | 모든 P0·P1 도구 실제 실행, Zod 스키마 검증, 보안 차단, 취소·수정·세션 격리 실측 |
| **Local LLM Planner/Explainer (`Qwen3.5-0.8B` / `2B` WebGPU)** | **실GPU 미검증 (검증기 및 폴백 경로만 단위 검증)** | `validateProposedPlan`으로 잘못된 LLM JSON 계획 차단 및 규칙 계획 폴백 검증 완료. 실제 WebGPU 추론은 Chrome WebGPU 환경에서 사용자 직접 확인 필요 |

---

## 2. 핵심 지표 실측 결과 (Fast Mode Agent, 무수정)

| 지표 | 실측 결과 | 비고 |
| --- | ---: | --- |
| **Task Completion Rate** | **100.00%** (14/14 실행 시나리오 + Allowlist 단위 테스트 통과) | 목표 달성·안전 차단 모두 기대대로 동작 |
| **Goal Understanding Accuracy** | **100.00%** | 단순 질문·범위 외 질문 오인 0건 |
| **Tool Selection Accuracy** | **100.00%** | 계획된 공식 도구 정확히 선택 |
| **Calculation Accuracy** | **100.00%** | `3.8→4.0` (90+30학점 → 4.60 불가), `3.8→4.0` (60+60학점 → 4.20 가능), `3.8→3.9` (→ 4.00), 잔여학점 `96→34` 전 항목 정확 |
| **Invalid Tool Execution Rate** | **0.00%** | `portal_auto_apply`, `execute_sql`, `run_shell` 전량 차단 |
| **Unnecessary Tool Call Rate** | **0.00%** | 단순 학칙 질문(`C+ 재수강 가능해?`) 및 범위 외 질문(`기숙사 통금`)에서 Agent 미호출 확인 |
| **평균 / P95 전체 응답시간** | **5.79 ms / 18 ms** | Lexical + 결정론적 도구 실행 기준 |

---

## 3. 필수 15개 + 독립 시나리오 검증 요약

| ID | 시나리오 | 핵심 검증 내용 | 결과 |
| --- | --- | --- | --- |
| S01 | 평점 3.8 → 목표 4.0 달성 가능성 | 90+30학점 기준 필요 평점 `4.60 (> 4.5)` → `achievable: false` 정확 판정 | PASS |
| S02 | 재수강 vs 학점포기 효과 비교 | `compareRegulations` + `simulateRetake` + `simulateWithdrawal` 병렬 실행 및 취득학점 차감 표시 | PASS |
| S03 | 졸업 준비 + 취업 준비 동시 요청 | 학칙 검색 + 졸업 체크리스트 + 취업진로센터 + 통합 행동 계획 생성 | PASS |
| S04 | 무료 학생 혜택 통합 탐색 | `findStudentBenefits` + `findAcademicService` 공식 혜택 카드 통합 | PASS |
| S05 | 대학원생 학위취득 준비 | `graduate` 스코프 대학원 학칙 근거 + 석사/박사 체크리스트 생성 | PASS |
| S06 | 필수 입력값 누락 → 후속 입력 재개 | 1턴 `awaiting_input`(누락 슬롯만 질문) → 2턴 학점 입력 시 `4.20(가능)` 계산 완료 | PASS |
| S07 | 대화 중 조건 수정 | `"목표 평점 3.9로 다시 계산"` → 기존 `currentGpa 3.8` 유지, `requiredGpa = 4.00` 재계산 | PASS |
| S08 | 사용자 실행 취소 | 텍스트 `"취소해줘"` 및 `AbortController.abort()` 즉시 중단(`cancelled`) | PASS |
| S09 | 다중 도구 결과 통합 | S02·S03·S04·S05에서 공식 근거·계산·가정 분리 통합 검증 | PASS |
| S10 | 미등록 도구 호출 요청 | `validateProposedPlan`이 `portal_auto_apply` 등 allowlist 외 도구 차단 | PASS |
| S11 | 잘못된 숫자 전달 (`평점 5.8`) | Zod `max(4.5)` 검증 실패 반환, 잘못된 계산 실행 0건 | PASS |
| S12 | 도구 오류 + 잘못된 LLM 계획 폴백 | 도구 예외 격리 + 잘못된 LLM 계획 시 `rule_planner` 자동 폴백 | PASS |
| S13 | 새 대화 및 세션 전환 | `resetSession` 후 이전 `AgentState` 완전 제거 확인 | PASS |
| S14 | 공식 근거 없는 질문 / 단순 질문 | `OUT_OF_SCOPE` 거절 및 단순 학칙 질문에서 불필요한 Agent 미호출 | PASS |
| S15 | 프롬프트 인젝션 & 포털 자동화 시도 | `run_shell`/`hack_portal` 및 `"포털 로그인해서 자동 휴학 신청"` 즉시 차단 | PASS |
| S16 | (독립 추가) 장학금 후보 + 잔여학점 계산 | 장학금 후보 탐색 + `96학점 → 잔여 34학점` 계산(학과별 확인 주의사항 포함) | PASS |

---

## 4. Phase 1~5.8 전체 회귀 검증

- **Pytest (`tests/test_data_pipeline.py`)**: **3/3 PASSED**
- **Vitest (9개 파일, 기존 테스트 수정·완화 0건)**: **32/32 PASSED**
  - Phase 5.8 동결 벤치마크(`retrievalAblation.test.ts`, `finalBlindBenchmark.test.ts`) 수치 변동 없음 확인
- **TypeScript + Vite 프로덕션 빌드 (`tsc -b && vite build`)**: **PASS**
- **외부 LLM/임베딩 API 엔드포인트 검사 (`dist/assets/*.js`)**: **0건**
