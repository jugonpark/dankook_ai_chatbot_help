# DKU Rule Finder Phase 6 — Tool Registry Schema

작성일: 2026-12-03  
정의 파일: `src/services/agent/toolRegistry.ts`  
검증 엔진: `zod` (`inputSchema`, `outputSchema`) + `TOOL_ALLOWLIST`

---

## 1. 등록 도구 목록 (총 13개: P0 7종 + P1 6종)

### 1.1 P0 도구 (핵심 검색·계산·비교)

| `toolId` | 이름 | `executionMode` | `requiredSlots` | `supportedAudience` | `timeout` | `riskLevel` | 근거/계산 규칙 |
| --- | --- | --- | --- | --- | ---: | --- | --- |
| `searchRegulations` | 학칙·시행세칙 검색 | `local_retrieval` | `query` | `all`, `undergraduate`, `graduate` | 4,000ms | `low` | Phase 5.8 동결 하이브리드 검색 재사용 |
| `searchCampusLife` | 대학생활 정보 검색 | `local_retrieval` | `query` | `all`, `undergraduate`, `graduate` | 3,000ms | `low` | `life_items.json` 공식 데이터 검색 |
| `calculateGPA` | 예상 누적 평점 계산 | `deterministic_calc` | `currentGpaCredits`, `currentGpa`, `nextGpaCredits`, `expectedNextGpa` | `all`, `undergraduate`, `graduate` | 1,500ms | `low` | `학칙 시행세칙 제12조`, P/F 분모 제외 |
| `calculateTargetGPA` | 목표 평점 달성 가능성 계산 | `deterministic_calc` | `currentGpaCredits`, `currentGpa`, `targetGpa`, `remainingGpaCredits` | `all`, `undergraduate`, `graduate` | 1,500ms | `low` | 4.5 만점 기준 초과 시 불가 판정 + 재수강/포기 안내 |
| `simulateRetake` | 재수강 효과 시뮬레이션 | `deterministic_calc` | `currentGpaCredits`, `currentGpa`, `retakeCredits` | `undergraduate`, `all` | 1,500ms | `low` | `제7조`: C+ 이하, 학기 최대 6학점, 최고 A(4.0) 상한, 취득학점 유지 |
| `simulateWithdrawal` | 학점포기 효과 시뮬레이션 | `deterministic_calc` | `currentGpaCredits`, `currentGpa`, `waiveCredits` | `undergraduate`, `all` | 1,500ms | `low` | `제7조의3`: 4학기 이상, 총 6학점, W 처리·취득학점 차감, 의·치·약·유예 제외 |
| `compareRegulations` | 학사 제도 비교 | `structured_builder` | `query` | `all`, `undergraduate`, `graduate` | 2,000ms | `low` | 공식 규정 비교표 4종 재사용 |

### 1.2 P1 도구 (개인 맞춤 학사·혜택·행동 계획)

| `toolId` | 이름 | `executionMode` | `requiredSlots` | `supportedAudience` | `timeout` | `riskLevel` | 안전 가드레일 |
| --- | --- | --- | --- | --- | ---: | --- | --- |
| `calculateRemainingCredits` | 잔여 이수학점 계산 | `deterministic_calc` | `earnedCredits` | `all`, `undergraduate`, `graduate` | 1,500ms | `low` | 학과·입학연도별 상이 명시, 기본 기준 가정 표기 |
| `createGraduationChecklist` | 졸업·학위취득 체크리스트 | `structured_builder` | — | `all`, `undergraduate`, `graduate` | 1,500ms | `low` | 학부/대학원 분리, 졸업 확정 금지(포털 자가진단 안내) |
| `findScholarships` | 장학금 제도 후보 탐색 | `local_retrieval` | — | `all`, `undergraduate`, `graduate` | 2,500ms | `low` | 수혜 확정 금지, 후보 및 포털 장학 공지 경로 안내 |
| `findStudentBenefits` | 무료 학생 혜택 탐색 | `local_retrieval` | — | `all`, `undergraduate`, `graduate` | 2,500ms | `low` | 공식 등록 혜택(MS 365, MATLAB, SPSS, IT4U)만 반환 |
| `findAcademicService` | 교내 행정·취업 서비스 탐색 | `local_retrieval` | `query` | `all`, `undergraduate`, `graduate` | 2,500ms | `low` | 취업진로센터, 영웅스토리, 인터넷 증명발급 등 공식 링크 |
| `createActionPlan` | 개인 맞춤 행동 계획 수립 | `structured_builder` | `goal` | `all`, `undergraduate`, `graduate` | 1,500ms | `low` | 선행 도구 검증 완료 후에만 실행(`dependsOn`) |

---

## 2. 공통 출력 스키마 (`GenericOutputSchema`)

```ts
{
  ok: boolean,
  summary: string,
  evidenceIds: string[],    // 공식 학칙 조항 ID 또는 DKU-LIFE-* ID
  assumptions: string[],    // 계산 가정 및 공식 확인 필요 사항
  data?: Record<string, unknown>
}
```
