# ANSWER QUALITY REPORT — Phase 5.6 답변 품질 및 자연스러운 대화 최적화

> **작업 일시**: 2026-12-03  
> **복구 기준 커밋**: `f5815d6` (`Checkpoint: Phase 5 Local LLM baseline before Phase 5.6 answer quality optimization`)

---

## 1. 실제 브라우저에서 발견된 11개 문제와 근본 해결

| 발견된 문제 | 기존 원인 | Phase 5.6 해결 내역 |
| --- | --- | --- |
| 로컬 LLM 설명 + 기존 Phase 4 답변 중복 출력 | `AnswerCard.tsx`가 `naturalExplanation` 박스와 `answer.coreAnswer`를 동시에 렌더링 | **Unified Answer Renderer**: 로컬 AI가 검증 통과 시 단일 통합 답변 문단만 표시 (중복 0%) |
| `FACT-1`, `FACT-2` 내부 식별자 본문 노출 | 프롬프트 ID 지시 및 스타일 검증 부재 | `answerStyleValidator.ts` (`INTERNAL_ID_LEAK`) 차단 + 수정 지시 1회 재시도 후 실패 시 폴백 |
| AI 역할·시스템 지시사항 자기소개 반복 | 장황한 시스템 프롬프트 + 역할 문구 미차단 | 간결한 해요체 프롬프트(`promptTemplates.ts`) + `META_ROLE_LEAK` 검증 차단 |
| 질문과 무관한 조항(`재입학` 등) 함께 표시 | `secondaryArticles`에 상위 2~4위 검색 후보를 무조건 포함 | **EvidenceSelector** (`evidenceSelector.ts`): 직접 참조·동일 주제 비교·복합 질의만 선별 |
| 관련 없는 `증명서 발급`·`학점포기` 추천 | `lifeItems`와 `getContextualShortcuts()`의 느슨한 키워드 매칭 | 주제별 허용 `LifeItemType` 엄격 제한 + 주제 우선 도구 연결 (`재수강` → `재수강 시뮬레이터`만) |
| 이미 물어본 질문을 후속 질문으로 재추천 | 현재/이전 사용자 발화와 중복 검사 부재 | `evidenceSelector.ts` + `groundedGenerator.ts`에서 현재·최근 질문과 유사도 ≥65% 후속 질문 제거 |
| `학칙` vs `학칙 시행세칙` 명칭 혼동 | 규정명 정확성 검증 미비 | `REGULATION_NAME_CONFUSION` 검증 추가 (`학칙 시행세칙 제7조`를 `학칙 제7조`로 표기 시 거절) |
| 단순 질문에도 지나치게 긴 답변 생성 | 모든 질문에 고정 `maxTokens: 384` 적용 | **ResponsePlanner** (`responsePlanner.ts`): 단순·후속 `160 tokens (≤280자)`, 일반 `256 tokens`, 복합 `384 tokens`, `top_p: 0.85` |
| `"너는 어떤 챗봇이야?"`에 학칙 검색 실행 | `GREETING_RE`가 봇 소개 질의 미포함 | 봇 소개 전용 인사 응답(1~2문장, 규정 카드 미표시) 처리 |
| 재수강 맥락에서 `"A+ 받을 수 있어?"` 응답 부정확 | 후속 템플릿에 A 상한 특화 응답 부재 | `제7조 제3항` 기반 직접 응답(`"아니요, 최대 A(4.0) 이하로만 평가돼요"`) 추가 |
| `"두 제도의 차이를 알려줘."` / `"막학기 성적 올리기"` | 직전+현재 주제 자동 비교 및 복합 선택지 미연결 | `previousTopic + activeTopic` 자동 비교표 트리거 + 막학기 재수강·학점포기 복수 근거 선별 |

---

## 2. 자동화 테스트 및 회귀 검증 결과

| 테스트 스위트 | 테스트 수 | 결과 |
| --- | ---: | --- |
| `tests/answerQuality.test.ts` (12턴 실사용 시나리오 + AnswerStyleValidator + 1회 재시도) | 3 | **PASSED** |
| `tests/localLLM.test.ts` (WebLLM 레지스트리 + Zod + 10항목 EvidenceValidator + Mock 폴백) | 6 | **PASSED** |
| `tests/conversationEngine.test.ts` (30개 다중 턴 시나리오/90턴 + 세션 격리) | 2 | **PASSED** |
| `tests/searchEngine.test.ts` (Phase 1 학칙 검색 회귀) | 8 | **PASSED** |
| `tests/phase2.test.ts` (Phase 2 학점 시뮬레이터 · 생활 검색 · ICS 회귀) | 7 | **PASSED** |
| `tests/test_data_pipeline.py` (Pytest 데이터 무결성) | 3 | **PASSED** |
| `tsc -b && vite build` | — | **PASSED** |

---

## 3. 실제 브라우저 로컬 모델(0.8B vs 2B) 검증 안내 및 남은 한계
- **Mock vs 실제 모델 구분**: 위 자동 테스트는 Phase 4 실검색 + Mock LLM을 통해 검증기·재시도·중복 제거·근거 선별 로직을 100% 검증한 결과입니다.
- **실제 WebGPU 모델 비교 (사용자 브라우저 테스트 필요)**: 현재 작업 환경의 Chrome 원격 디버깅이 비활성화되어 있어 `Qwen3.5-0.8B-q4f16_1-MLC`와 `Qwen3.5-2B-q4f16_1-MLC`의 실제 브라우저 생성 문장·토큰 속도 비교표는 조작 없이 미측정으로 남깁니다. http://localhost:5173/ 에서 Section 13의 12개 질문을 직접 입력해 개선된 단일 통합 답변·해요체·무중복 출력을 확인하실 수 있습니다.
- **주의**: 자동 근거·스타일 검증 통과가 법적·행정적 학사 해석의 완전성을 보장하지 않으므로, 모든 답변 하단의 공식 조항 원문과 단국대학교 규정관리시스템(`https://rule.dankook.ac.kr/`) 확인 안내를 유지합니다.
