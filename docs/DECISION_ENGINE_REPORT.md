# DAN:IT Decision Engine 개발 및 최종 배포 보고서

## 1. 작업 개요
- **STEP 1 실배포 검증 완료**:
  - 커밋 `9710491` + `89b7bf5` (`npm ci --onnxruntime-node-install-cuda=skip`, `actions/configure-pages@v5`) 푸시 및 GitHub Pages 활성화 후, **GitHub Actions Run `47369734638`** `completed / success` 및 공개 URL `https://jugonpark.github.io/dankook_ai_chatbot_help/` **HTTP 200** 실접속 확인.
- **STEP 2 목적**: 기존 단순 시간표·학점 관리 기능을 넘어, **단국대 공식 학칙과 학생 개인 데이터(IndexedDB)를 결합한 온디바이스 학사 의사결정 AI (`DAN:IT Decision Engine`)** 완성.
- **절대 제약 준수**: 기존 검색 알고리즘·평가 기준 무변경, 외부 AI 추론 API 0건, 상시 백엔드 서버 0건, 공식 졸업 판정·수강 가능 여부 임의 확정 금지, 초기 메인 번들 경량화 유지.

---

## 2. 구현 기능 (`src/services/personal/decisionEngine.ts`)

### 2.1 핵심 기능 1 — 나의 학사 건강진단 (`runAcademicHealthCheck`)
7개 공식 학칙 연동 항목을 **`충족` / `미충족` / `확인 필요` / `해당 없음`** 으로 분류합니다.
1. **졸업 목표 대비 학점** (`DKU-2-1-1-ARTICLE-47`): 사용자 미설정 시 `130`학점을 임의 적용하지 않고 `확인 필요` 보류.
2. **전공 · 교양 이수 현황**: 전공/교양 취득학점 집계, 영역별 목표 미설정 시 `확인 필요`.
3. **재수강 검토 대상** (`DKU-2-1-2-ARTICLE-7`): 확정 성적 `C+` 이하 후보 분석, 없으면 `해당 없음`.
4. **학점포기 가능 조건** (`DKU-2-1-2-ARTICLE-7-3`): 기사용 학점포기 6학점 한도 점검 + 4학기 이상/단과대 제외/유예 불가 안내.
5. **학사경고 관련 확인** (`DKU-2-1-2-ARTICLE-8`, `DKU-2-1-1-ARTICLE-43`): 확정 정규 학기 평점 `1.75` 미만 감지.
6. **졸업인증 및 필수 요건** (`DKU-2-1-1-ARTICLE-47`): 항상 `확인 필요` 유지(포털 졸업자가진단 필수 확인, 공식 졸업 임의 확정 금지).
7. **놓치고 있는 신청 · 마감 일정**: 마감 경과 미완료(`미충족`), 7일 이내 임박(`확인 필요`) 점검.

### 2.2 핵심 기능 2 — AI 학업 전략 시뮬레이터 (`simulateAcademicStrategies`)
- 기존 **0/1 Knapsack DP** (`computeDeterministicRetakeStrategy`) 및 **원시 평점합계** (`rawTotalQualityPoints`) 재사용.
- 신규 수강과 재수강을 합친 **전체 학기 수강학점 상한**(`maxSemesterCredits`) 및 재수강 6학점·A(4.0) 상한 반영.
- 5가지 전략 비교: **평점 최대화**, **졸업학점 충족 우선**, **수강 부담 최소화**, **신규 수강·재수강 균형**, **사용자 지정 목표**.
- 전략별 예상 평점(`ΔGPA`), 취득학점 증가, 남은 졸업 목표학점, 적용 규정, 가정, 장단점 + 경량 SVG 비교 막대 그래프 제공.

### 2.3 핵심 기능 3 — AI 학사행정 해결 플랜 (`buildAcademicAdminPlan`)
- 학사경고 예방, 졸업유예·초과학기·재수강 고민, 휴학·복학 등 복합 학사 고민에 대해
  **개인 상황 분석 → 공식 학칙 근거 → 적용 조건 → 선택지 비교 → 준비 서류 → 담당 부서 연결 → 일정 등록 제안** 7단계 제공 (사용자 확인 없는 자동 DB 수정 0건).

### 2.4 UI · 대화 연동 (지연 로딩 유지)
- **챗봇 (`personalAgent.ts` 지연 청크)**: `"내 학사 건강진단 해줘"`, `"18학점 기준으로 AI 학업 전략 비교해줘"`, `"졸업유예 고민 해결 플랜 짜줘"` 자연어 실행.
- **MY 단잇 (`MyDanitPage.tsx` 지연 청크)**: `학사 진단 · 전략 AI` 탭에 7개 건강진단 카드(클릭 가능한 공식 조항 원문 버튼 포함), 인터랙티브 학업 전략 시뮬레이터(학기 상한/신규 예상 성적 선택 + SVG 비교 차트 + 전략 카드), 해결 플랜 바로가기 제공.

---

## 3. 자동 검증 결과 (Verified)
- **Pytest**: `3/3 PASSED`
- **Vitest**: `13/13 파일, 50/50 PASSED` (`tests/decisionEngine.test.ts` 3개 통합 테스트 포함 — 기존 50개 자동화 테스트 전부 유지 + 신규 3개 추가, 총 53개 자동화 테스트!)
- **TypeScript + Production Build**: `tsc -b && vite build` **PASS** (초기 메인 번들 500 kB 미만 유지, 외부 LLM API 0건)
- **GitHub Pages 실배포**: 푸시 후 최신 Actions 실행 및 공개 URL(`https://jugonpark.github.io/dankook_ai_chatbot_help/`) HTTP 200 재확인.

---

## 4. 미검증 항목 (Honest Unverified Items)
- 실제 Chrome/Safari 브라우저 UI 클릭 시나리오 및 IndexedDB 새로고침 영속성 수동 확인
- 실제 모바일 기기(375~430px) 화면 및 가상 키보드 레이아웃 확인
- 브라우저 개발자 도구 네트워크 탭 실시간 모니터링
