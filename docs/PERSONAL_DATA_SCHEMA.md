# 단잇 (DAN:IT) — Personal Academic Data Schema

작성일: 2026-12-04  
저장소 엔진: 브라우저 네이티브 `IndexedDB` (`danit_personal_academic_v1`, version `1`, 외부 DB 라이브러리 0건)  
정의 파일: `src/types/personal.ts`, `src/services/personal/personalDb.ts`, `src/services/personal/backupService.ts`

---

## 1. 스냅샷 스키마 (`schemaVersion: "1.0.0"`)

| 영역 | 타입 | 주요 필드 | 비고 |
| --- | --- | --- | --- |
| **학사 프로필** | `PersonalAcademicProfile` | `targetGpa`, `graduationTargetCredits`, `majorTargetCredits`, `geTargetCredits`, `updatedAt` | 초기값 `null` (가짜 130 자동 저장 금지) |
| **과목 성적** | `PersonalCourseRecord` | `id`, `academicYear`, `semester`, `courseCode?`, `courseName`, `credits`, `grade`, `courseCategory`, `gradeStatus`, `retakeOf?`, `createdAt`, `updatedAt` | 동일 `(year, semester, courseName)` 중복 감지; 타 학기 동명 과목은 `retakeOf` 자동 연결 |
| **시간표 (P1)** | `TimetableEntry` | `id`, `academicYear`, `semester`, `courseName`, `dayOfWeek`, `startTime`, `endTime`, `room?`, `campus?` | 명시적 `HH:MM` 시간만 사용 (미확인 교시 매핑 금지) |
| **과제·시험 (P1)** | `PersonalTaskItem` | `id`, `title`, `kind`, `courseName?`, `dueDate`, `dueTime?`, `priority`, `completed`, `createdAt` | RFC 5545 `.ics` 내보내기 지원 |
| **변경 이력** | `PersonalChangeLogEntry` | `id`, `timestamp`, `action`, `entityType`, `summary` | 최근 50건 자동 기록 |

---

## 2. 열거형 제약

- **학기 (`SemesterTerm`)**: `1학기`, `2학기`, `여름계절학기`, `겨울계절학기`
- **이수구분 (`CourseCategory`)**: `전공필수`, `전공선택`, `교양필수`, `교양선택`, `기타`, `미분류`
- **성적 상태 (`GradeStatus`)**: `confirmed`(확정 성적), `expected`(예상 성적), `enrolled`(수강 중), `waived`(학점포기 W)
- **등급 (`LetterGrade`)**: `A+`, `A`, `B+`, `B`, `C+`, `C`, `D+`, `D`, `F`, `P`, `NP`
