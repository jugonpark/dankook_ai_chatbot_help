# CONVERSATION TEST REPORT — 다중 턴 대화 엔진 평가 및 회귀 보고서

- **평가 일시**: 2026-12-03
- **평가 데이터셋**: `data/evaluation/multi_turn_scenarios.json` (**30개 시나리오, 총 90턴**)
- **원본 측정 결과**: `data/reports/conversation_evaluation_report.json` (조작 없는 실측치)

---

## 1. 다중 턴 대화 엔진 실측 성능 (30 시나리오 / 90턴)

| 평가 지표 | 실측 결과 | 비고 |
| --- | ---: | --- |
| **Policy / Intent Accuracy** | **100.00%** | 인사·감사·비교·계산·출처요청·슬롯확인·거절 전체 일치 |
| **Topic Tracking Accuracy** | **98.33%** | 20개 학사/생활 주제 추적 |
| **Contextual Retrieval Top-1 Accuracy** | **92.42%** | 후속 생략 질문 재구성 후 공식 조항 Top-1 일치 |
| **Contextual Retrieval Top-3 Accuracy** | **100.00%** | 전체 검색 턴 Top-3 내 정답 조항 포함 |
| **Contextual Query Rewrite Rate** | **100.00%** | 생략형 후속 질문 재구성 성공률 |
| **Context Contamination Rate (맥락 혼입률)** | **0.00%** | 주제 전환 및 타 세션 간 맥락 혼입 0건 |
| **Out-of-Scope Refusal Accuracy** | **100.00%** | 기숙사·셔틀·식당·도서관 등 범위 외 질문 전건 안전 거절 |
| **Multi-turn Full Scenario Success Rate** | **83.33%** | 3턴 전체 Top-1까지 완벽 통과 25/30 시나리오 |
| **평균 응답 지연시간 (Lexical + DST)** | **1.14 ms** | 브라우저 Web Worker 실시간 처리 |

### 미스 분석 (6건, 모두 Top-3 내 포함)
- `S09`, `S27` (`조기졸업 평점 기준`, `조기졸업 신청 자격`): `제40조(조기졸업 신청자격)`와 `제40조의2(조기졸업 신청방법)`가 근소한 Lexical 점수 차로 순위가 뒤바뀜 (Top-2에 정답 포함, Hybrid 의미 검색 병행 시 개선).
- `S04` (`학부야` 슬롯 응답 후 `"학부 졸업하려면 몇 학점 필요해?"`), `S29` (`학점포기 최대 몇 학점`): `학점` 토큰 빈도가 높은 `제4조(학기당 수강학점)`가 Lexical 단독 Top-1으로 올라왔으나 Top-2에 정답 조항 포함.
- `S21` (`대학원 출석 인정 기준`): `출석 인정` 표현이 `excused_absence` 주제로 매칭되었으나 실제 조항은 `2-1-3 제29조` 정상 검색.

---

## 2. 세션 격리 및 기존 기능 회귀 테스트

| 테스트 스위트 | 결과 |
| --- | --- |
| `tests/conversationEngine.test.ts` (30 시나리오 + 세션 격리 + 초기화) | **2 / 2 PASSED** |
| `tests/searchEngine.test.ts` (Phase 1 학칙 검색 엔진) | **8 / 8 PASSED** |
| `tests/phase2.test.ts` (Phase 2 학점 시뮬레이터 · 생활 검색 · ICS) | **7 / 7 PASSED** |
| `tests/test_data_pipeline.py` (Pytest 데이터 무결성) | **3 / 3 PASSED** |
| `tsc -b && vite build` (프로덕션 빌드) | **PASSED** |
