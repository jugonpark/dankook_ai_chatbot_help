# 단잇 (DAN:IT) — Personal Academic Manager Architecture

작성일: 2026-12-04  
핵심 파일: `src/services/personal/*`, `src/hooks/usePersonalAcademic.ts`, `src/pages/MyDanitPage.tsx`

---

## 1. 핵심 기능 구현 범위 (P0 + P1 완료, P2 보류)

- **P0 (완료)**:
  1. **로컬 IndexedDB 개인 학사 DB** (`personalDb.ts`): `PersonalAcademicRepository` (브라우저 IndexedDB + 테스트용 메모리 백엔드).
  2. **자연어 성적 입력·수정·삭제 파서** (`nlCourseParser.ts`): 단일·일괄(쉼표/줄바꿈) 등록, 연도/학기/이수구분/성적상태 추출, 학기 누락 안내, 잘못된 학점/등급 거절, 중복 감지.
  3. **Preview-before-Write 확인 흐름** (`personalAgent.ts` + `AnswerCard.tsx`): *"아직 저장되지 않음 · 확인 대기"* 카드와 `[로컬 저장 확인]`/`[취소]` 버튼(또는 `"확인"`/`"취소"` 대화 응답)을 거쳐야만 DB에 반영.
  4. **기존 GPA 계산 엔진 연동** (`academicMetrics.ts`): 반올림 누적 방지(원시 평점합계 기반), `gpaCredits === 0`일 때 `null`(산정 불가) 반환, `retakeOf` F→A 취득학점 증가 vs C+→A 유지 정확 구분, `confirmed` vs `expected` 분리, `waived` 평점·취득학점 제외.
  5. **8개 개인 데이터 Agent Tool 등록** (`toolRegistry.ts`): 변경 도구 3종(`addCourseRecords`, `updateCourseRecord`, `deleteCourseRecord`, `requiresConfirmation: true`)과 읽기 도구 5종(`getSemesterGrades`, `getCumulativeGPA`, `getMajorGPA`, `analyzeRetakeCandidates`, `getGraduationProgress`) 엄격 분리.
  6. **MY 단잇 대시보드** (`MyDanitPage.tsx`): 누적·전공 평점, 취득학점, 목표 평점 분석, SVG 학기별·누적 평점 그래프, 이수구분별 학점, 재수강 후보, 학기별 과목 CRUD, 빈 상태 곰 마스코트 안내, JSON 백업/복원(Zod 검증+미리보기), CSV 내보내기, 성적만/전체 삭제.
- **P1 (완료)**:
  1. **개인 시간표**: 주간 시간표, 수업 시간 충돌 감지(`detectTimetableConflicts`), 오늘 다음 수업 안내(`getNextClassToday`).
  2. **과제·시험 일정**: D-Day, 우선순위, 완료 체크, RFC 5545 `.ics` 캘린더 내보내기(`buildPersonalTasksIcs`).
  3. **졸업 준비 개인화**: `GraduationPage.tsx`에 MY 단잇 개인 취득학점 및 사용자 설정 목표 대비 잔여학점 연동(공식 졸업 판정 아님 명시).
- **P2 (미구현 — 범위 외 보류)**: 성적표 이미지 로컬 OCR, 성적표 CSV 일괄 가져오기, 자격증/포트폴리오 관리.
