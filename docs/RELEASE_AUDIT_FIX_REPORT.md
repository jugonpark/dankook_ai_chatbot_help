# DAN:IT — Final Repository Audit & Release Fix 보고서

## 1. 작업 개요
- **기준 커밋**: `638b827`
- **최우선 목표**: GitHub Pages CI 배포 오류(`onnxruntime-node` Linux CUDA 404) 해결 및 개인 학사 데이터의 일관성·변경 안전성·시간표 정확성·재수강 최적화 정확도 확보.
- **절대 제약 준수**: 기존 검색 알고리즘 및 평가 기준 무변경, WebGPU 및 Local LLM 기능 유지, 외부 AI 추론 API 0건, 상시 백엔드 서버 0건, 회원가입 없음.

---

## 2. P0 해결 항목

### 2.1 GitHub Pages 배포 오류 해결 (`.github/workflows/deploy-pages.yml`)
- **원인**: Actions Run `47351698301`에서 Linux `ubuntu-latest` 환경 `npm ci` 시 `onnxruntime-node` CUDA 바이너리 다운로드 404 오류 발생.
- **조치**: 설치 명령을 `npm ci --onnxruntime-node-install-cuda=skip`으로 변경 (브라우저 WebGPU 및 Local LLM 기능은 그대로 유지).

### 2.2 개인 학사 데이터 일관성 (`GpaSimulatorPage.tsx`, `academicMetrics.ts`, `App.tsx`)
- `GpaSimulatorPage`에 `personalSnapshot`·`personalSummary`를 읽기 전용 복사본으로 연동하고, 상단에 **예시 데이터 vs MY 단잇 불러온 복사본(원본 DB 미변경)** 상태 배너 및 `MY 단잇 성적 불러오기` / `예시 데이터로 전환` 버튼을 배치했습니다.
- 시뮬레이터에서 과목을 수정·재수강·학점포기해도 MY 단잇 IndexedDB 원본은 변경되지 않습니다.
- 졸업 요구학점 `130`을 개인의 실제 기준으로 자동 확정하지 않고 `null`(미설정) 상태로 시작해 사용자가 직접 입력하도록 변경했습니다.
- `academicMetrics.ts`에 `rawTotalQualityPoints` 및 `calculateRequiredGradeFromRawQP()`를 추가하여 목표 평점 계산 시 반올림 오차를 제거했습니다.

### 2.3 개인 데이터 변경 안전성 (`personalDb.ts`, `backupService.ts`, `personalAgent.ts`, `usePersonalAcademic.ts`, `AnswerCard.tsx`, `App.tsx`)
- **Stale `mutationId` 차단**: 확인/취소 콜백에 `(conversationId, mutationId)`를 명시 전달하여, 이전 등록 카드 클릭이 현재 대기 중인 다른 요청을 실행하거나 취소하지 못하도록 차단했습니다.
- **세션 정리**: 새 대화, 대화 삭제, 요청 취소 시 `clearChatMutationSession`을 호출해 대기 요청을 정리합니다.
- **저장 실패 복구**: `confirmPendingMutation`에서 DB 쓰기 실패 시 `committedMutationIds`를 롤백하고 예외를 전파해, UI(`AnswerCard.tsx`)가 성공 메시지를 표시하지 않고 오류 상태를 표시하도록 수정했습니다.
- **동시 IndexedDB 쓰기 직렬화**: `PersonalAcademicRepository`에 내부 프로미스 큐(`enqueueWrite`)를 적용해 동시 다중 쓰기(`Promise.all`) 시 데이터 유실을 원천 차단했습니다.
- **백업 복원 참조 무결성**: `sanitizeRetakeReferences()`를 `previewPersonalBackupRestore`, `restoreSnapshot`, `deleteCourse`에 적용해 존재하지 않는 ID나 자기 자신을 가리키는 `retakeOf` 링크를 자동 정리합니다.

### 2.4 시간표 정확성 (`personal.ts`, `academicMetrics.ts`, `nlScheduleParser.ts`, `personalAgent.ts`, `MyDanitPage.tsx`, `ChatPage.tsx`)
- **활성 학기 설정**: `PersonalAcademicProfile`에 `activeAcademicYear`·`activeSemester`를 추가하고, `MyDanitPage` 시간표 탭에서 설정 가능하게 했습니다.
- **활성 학기 필터링**: `오늘의 단잇`(`ChatPage.tsx`), `getNextClassToday`, `"오늘 시간표 알려줘"`, `"다음 수업 뭐야?"`에 활성 연도·학기 필터(`filterTimetableByActiveTerm`)를 적용했습니다.
- **엄격한 검증 및 다중 대상 선택**:
  - 사용자가 명시한 연도·학기(예: `2025년 2학기`) 유지.
  - 누락된 요일을 월요일로 자동 지정 금지(`missingDayOfWeek`).
  - 유효하지 않은 날짜(`2026-02-30` 등) 및 시각(`25:00`, `14:00~13:00` 등) 거절.
  - 동일 과목이 여러 건이면 오삭제를 막기 위해 목록을 보여주고 요일/학기 지정을 요청.
  - 대화형 시간표·일정 수정(`updateTimetableEntry`, `updateTask`) 및 `nlCourseParser` 도메인 충돌 방지(`시간표`/`과제`/`시험` 키워드 보호) 적용.

---

## 3. P1 해결 항목

### 3.1 재수강 전략 개선 (`retakeStrategy.ts`)
- 기존 12개 후보 비트마스크 제한을 제거하고, 전체 재수강 후보를 대상으로 0.5학점 단위 정수 용량(6학점 = 12단위) **0/1 Knapsack 동적 계획법(DP)** 을 적용했습니다.
- 반올림 전 원시 평점합계(`rawTotalQualityPoints`)를 사용하며, F 과목(학점포기 시 취득학점 차감 0, `-0` 정규화), 평점 산정학점 0, 15개 이상 후보 과목 경계조건을 모두 검증했습니다.

### 3.2 성능 개선 (`usePersonalAcademic.ts`)
- `PersonalAgentController`(및 `nlCourseParser`, `nlScheduleParser`, `retakeStrategy`)를 `usePersonalAcademic` 내부에서 동적 `import()`로 지연 로딩하여 초기 메인 번들을 경량화했습니다.

---

## 4. 자동 검증 결과 (Verified)
- **Pytest**: `3/3 PASSED` (`tests/test_data_pipeline.py`)
- **Vitest**: `12/12 파일, 47/47 PASSED` (신규 `tests/releaseAuditFix.test.ts` 6개 시나리오 포함, Phase 5.8 Top-1 **95%** / Top-3 **98%** 및 Phase 6 Agent **100%** 변동 없음)
- **TypeScript + Production Build** (`tsc -b && vite build`): **PASS** (외부 LLM API 0건)

---

## 5. 미검증 항목 (Honest Unverified Items)
현재 환경에서 자동화 Chrome 원격 디버깅 및 외부 브라우저 접속이 비활성화되어 아래 항목은 미검증으로 기록합니다.
- 실제 Chrome/Safari 브라우저에서의 IndexedDB 저장·복원 수동 확인
- 실제 모바일 기기 화면(375~430px) 및 가상 키보드 인터랙션 확인
- 실제 브라우저 개발자 도구 네트워크 탭 검사
- GitHub Actions 배포 완료 후 GitHub Pages 공개 URL 실제 접속 확인 (푸시 후 Actions 로그 및 공개 URL 확인 필요)
