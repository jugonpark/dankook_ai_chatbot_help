# DAN:IT — Personal Intelligence & Daily Campus Assistant 개발 및 감사 보고서

## 1. 작업 개요 및 기준 커밋
- **백업 체크포인트 커밋**: `35b610d` (`Checkpoint: Personal Academic Manager P0+P1 complete before Personal Intelligence expansion`)
- **목적**: 기존 Personal Academic Manager 구현을 감사·안정화하고, 저장된 개인 성적·시간표·과제/시험 데이터를 일상 대학생활에 바로 활용하는 Personal Intelligence 기능을 온디바이스(IndexedDB + 로컬 규칙·조합 최적화)로 확장.
- **절대 제약 준수**: 외부 AI 추론 API 0건, 상시 백엔드 서버 0건, 회원가입/포털 계정 연동 없음, 단잇(DAN:IT) 브랜드 및 곰 마스코트 유지, 기존 Phase 1~7 검색·대화·Local LLM·Agent 기능 및 평가 기준 무변경.

---

## 2. 기존 구현 감사 및 안정화 (Audit & Fixes)

| 감사 항목 | 발견 및 조치 내용 | 근거 파일 |
|---|---|---|
| **동일 과목명 `retakeOf` 자동 확정 금지** | 기존 `addCourses`에서 다른 학기에 같은 `courseName`이 있으면 자동으로 `retakeOf`를 연결하던 동작을 제거했습니다. 이제 사용자가 명시적으로 `retakeOf`를 지정(확인)한 경우에만 재수강 대체로 연결되며, 후보 탐색은 `findPotentialRetakeCandidates()`로 분리했습니다. | `src/services/personal/personalDb.ts` |
| **저장 확인 버튼 중복 실행 방지** | ① `PersonalAgentController`에 동기적 `committedMutationIds` + 단조 증가 `mutationSeq`를 적용해 동시 더블클릭(`Promise.all`)이나 재호출 시 두 번째 요청이 `null`을 반환하도록 차단했습니다. ② `AnswerCard.tsx`에 `mutationHandled` 상태를 추가해 클릭 즉시 확인/취소 버튼을 비활성화합니다. | `src/services/personal/personalAgent.ts`, `src/components/Chat/AnswerCard.tsx` |
| **공식 성적 / 사용자 입력 / 예상 성적 구분** | 확정(`confirmed`), 예상(`expected`), 수강 중(`enrolled`), 학점포기(`waived`)를 분리 집계하고, 모든 개인 답변에 자체 관리 로컬 성적 고지를 유지합니다. | `src/services/personal/academicMetrics.ts` |
| **이전 세션·취소 요청 안전 차단** | 새 질문 입력 시 미확인 `pendingMutation` 즉시 폐기, 취소 시 DB 무변경 유지. | `src/services/personal/personalAgent.ts` |
| **백업 복원 및 저장소 오류 처리** | Zod 스키마 검증 기반 `previewPersonalBackupRestore`를 유지하며, 손상 JSON 업로드 시 기존 데이터 손실 없이 오류를 반환합니다. | `src/services/personal/backupService.ts` |

---

## 3. 신규 구현 기능 (P0 + P1)

### 3.1 P0 — 성적 일괄 가져오기 (`bulkGradeImporter.ts`, `MyDanitPage.tsx`)
- **지원 형식**: 학기별 블록 다중 줄 텍스트, TSV(탭 구분), CSV(쉼표 구분), `.csv`/`.tsv`/`.txt` 파일 업로드.
- **편집 가능한 미리보기 UI**:
  - 연도·학기·과목명·학점·성적 등급·이수구분을 테이블에서 직접 수정 가능.
  - 누락·오류 항목은 임의 생성하지 않고 `issues` 배지로 표시하며 자동 선택 해제.
  - 기존 DB 동일 학기 과목은 `중복 과목`으로 표시.
  - 이전 학기 동일 과목명이 발견되면 `재수강 연결 (이전 학기 과목)` 체크박스를 **기본 해제(`linkAsRetake: false`)** 상태로 제공하여 사용자 명시 확인 시에만 `retakeOf`를 연결.
  - `[선택한 N개 과목 일괄 저장]` 버튼으로 단일 배치 저장.

### 3.2 P0 — 오늘의 단잇 (`ChatPage.tsx`, `App.tsx`)
- **Chatbot-First UX 유지**: 저장된 개인 데이터(성적·시간표·과제)가 0건이면 기존 환영 화면을 그대로 유지.
- **개인 데이터 존재 시 요약 패널 표시**:
  - 오늘 요일 등록 수업 수 및 다음 수업(시각·강의실)
  - 미완료 개인 과제·시험 일정 상위 2건 + D-Day (`개인 일정` 배지)
  - 확정 누적 평점·취득학점·사용자 설정 졸업 목표 진행률
  - 공식 학사일정 (`공식 일정` 배지로 개인 일정과 시각적으로 명확 분리)
  - `재수강 전략 분석`, `MY 단잇 열기` 바로가기 버튼

### 3.3 P0 — 대화형 시간표 및 과제/시험 관리 (`nlScheduleParser.ts`, `personalAgent.ts`)
- **시간표**: `"오늘 시간표 알려줘"`, `"다음 수업 뭐야?"`, `"내 시간표 보여줘"`, `"월요일 09:00~10:30 전자회로 공학관 301호 시간표 등록해줘"`, `"전자회로 시간표 삭제해줘"`.
  - `"1교시"`처럼 교시 번호만 입력한 경우 임의 시각으로 추정하지 않고 정확한 `HH:MM~HH:MM` 시각 입력을 요청(`missingExplicitTime`).
- **과제·시험 일정**: `"내 과제 목록 알려줘"`, `"내일까지 운영체제 과제 등록해줘"`, `"운영체제 과제 완료 처리해줘"`, `"운영체제 과제 삭제해줘"`.
  - `"오늘"`/`"내일"`/`"모레"`는 기기 현재 로컬 날짜 기준으로 `YYYY-MM-DD`를 계산하고, 미리보기 경고 문구로 계산된 날짜를 사용자에게 확인받음.
- **미리보기 후 저장 확인**: 모든 추가·완료·삭제는 `PendingCourseMutation.scheduleMutation`을 통해 확인 후에만 IndexedDB에 반영.

### 3.4 P1 — 결정론적 재수강 전략 최적화 & 근거 기반 시험 공부 계획 (`retakeStrategy.ts`)
- **재수강 전략 최적화 (`computeDeterministicRetakeStrategy`)**:
  - LLM 산술 계산 0건 — 학칙 시행세칙 제7조(`C+` 이하, 한 학기 최대 6학점, 최고 성적 `A=4.0`) 기준 모든 `<= 6학점` 부분집합을 정확 탐색하여 최대 ΔGPA 조합을 산출.
  - 동일 과목을 학칙 시행세칙 제7조의3 **학점포기**로 처리할 경우의 평점 변화와 취득학점 감소량을 나란히 비교.
- **시험 공부 계획 (`buildGroundedExamStudyPlan`)**:
  - 저장된 미완료 시험·과제를 마감일 순으로 정렬해 체크 가능한 `ActionPlanItem` 생성.
  - 사용자가 시험 범위를 입력하지 않으면 임의의 단원·챕터명을 절대 생성하지 않고, 강의계획서·수업 자료 확인 안내를 명시.

---

## 4. 자동 검증 결과 (Verified)

| 검증 항목 | 결과 | 비고 |
|---|---|---|
| **Pytest** (`tests/test_data_pipeline.py`) | **3/3 PASSED** | 공식 학칙 데이터 무결성 변동 없음 |
| **Vitest 전체** (11개 테스트 파일) | **11/11 파일, 41/41 PASSED** | 신규 `tests/personalIntelligence.test.ts` (6개 통합 테스트) 추가 및 통과 |
| **Phase 5.8 검색 성능 회귀** | **변동 없음 (PASS)** | 개발·회귀 100문항 Top-1 **95%**, Top-3 **98%**, 블라인드 52문항 Top-1 **90.38%**, Top-3 **100%** |
| **Phase 6 Agent 평가 회귀** | **변동 없음 (PASS)** | Task Completion **100%**, Calculation Accuracy **100%**, Invalid Tool **0%** |
| **TypeScript + Production Build** (`tsc -b && vite build`) | **PASS (6.80s)** | `MyDanitPage` 지연 청크 `43.18 kB` (`11.54 kB` gzip), 메인 `499.42 kB` (`149.71 kB` gzip) |

---

## 5. 미검증 항목 (Honest Unverified Items)
현재 실행 환경에 Chrome 원격 디버깅(`DevToolsActivePort`)이 활성화되어 있지 않아 아래 항목은 자동화 브라우저로 실측하지 못했습니다. 로컬 개발 서버(`http://localhost:5173/`)에서 직접 확인이 필요합니다.
- 실제 Chrome/Safari 브라우저에서의 IndexedDB 영속성 및 새로고침 유지 확인
- 실제 모바일 뷰포트(375px~430px)에서의 성적 일괄 가져오기 테이블 가로 스크롤 및 `오늘의 단잇` 카드 레이아웃
- WebGPU 환경에서의 Local LLM(`Qwen3.5-0.8B`/`2B`) 실제 응답 속도 벤치마크
