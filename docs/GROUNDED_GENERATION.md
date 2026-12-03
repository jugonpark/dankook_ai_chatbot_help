# GROUNDED GENERATION — 2계층 안전 응답 및 10항목 근거 검증 설계

## 1. 2계층 분리 원칙 (Verified Fact Layer vs Conversational Layer)

| 계층 | 담당 주체 | 포함 내용 | 변경 가능 여부 |
| --- | --- | --- | --- |
| **A. Verified Fact Layer** | Phase 1–4 검색 엔진 & 검수 DB | 공식 조항 번호, 규정명, 개정일, 적용 대상, 세부 조건, 예외사항, 기준표, GPA 계산 결과, 공식 URL | **LLM이 절대 수정 불가** |
| **B. Conversational Layer** | Local LLM (`Qwen3.5-0.8B/2B`) | 질문 맥락에 맞춘 자연스러운 한국어 요약 설명, 주의 문구, 후속 질문 제안 | **Zod + 10항목 검증 통과 시에만 표시** |

## 2. 10항목 근거 검증기 (`src/services/localLLM/evidenceValidator.ts`)

로컬 LLM이 출력한 JSON이 아래 10가지 중 **1건이라도 위반하면 즉시 폐기**하고 Phase 4 검수 답변으로 자동 폴백합니다:

1. `DELETED_ARTICLE_USED`: 삭제 조항(`status === 'deleted'`) 사용 차단
2. `UNRETRIEVED_SOURCE`: 제공된 `FACT-1`, `FACT-2` 외 미제공 근거 ID 참조 차단
3. `INVALID_ARTICLE_ID`: 검색 근거 원문에 없는 조항 번호(`제99조` 등) 생성 차단
4. `AUDIENCE_MISMATCH`: 학부 질의에 대학원 규정, 대학원 질의에 학부 규정 혼입 차단
5. `ALTERED_NUMBER`: 원문에 없는 학점·횟수·비율 수치(`12학점` 등) 생성 차단
6. `ALTERED_PERIOD`: 원문에 없는 기간(`5학기`, `10년` 등) 생성 차단
7. `MISSING_CRITICAL_EXCEPTION`: `의과대학·치과대학·약학대학·학사학위취득유예자·해병대군사학과` 등 핵심 예외 누락 차단
8. `FABRICATED_PROCEDURE`: 원문에 없는 임의의 신청 마감일(`매년 3월 15일까지 마감` 등) 생성 차단
9. `PROMPT_INJECTION_LEAK`: 시스템 프롬프트(`VERIFIED_FACTS`, `시스템 명령` 등) 노출 차단
10. `JSON_SCHEMA_INVALID` (`outputSchemas.ts`): Zod 엄격 스키마 위반 및 비JSON 출력 차단
