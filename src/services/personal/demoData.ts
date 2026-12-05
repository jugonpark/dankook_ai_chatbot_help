import type {
  CourseCategory,
  PersonalAcademicSnapshot,
  PersonalCourseRecord,
  SemesterTerm,
} from '../../types/personal';
import type { LetterGrade } from '../gpaCalculator';

/**
 * Realistic graduating-senior virtual student snapshot for "단잇 체험하기" (Demo Mode).
 * - 전자전기공학과 22학번 (죽전캠퍼스) · 2027년 2월 졸업예정
 * - Exact 124 earned credits & GPA computed 100% from actual virtual course records (zero hardcoded totals!)
 * - 3 retake candidates (일반물리 F, 전자회로 D, 신호및시스템 C+), 졸업 목표 130학점, 목표 평점 3.8
 * - 공학인증 포기서 제출 여부 미확인('unknown'), 영어교과 면제 미신청('not_submitted')
 * - Isolated in MemoryStorageBackend: resets on page reload & NEVER touches user's real IndexedDB!
 */
export function createDemoStudentSnapshot(): PersonalAcademicSnapshot {
  const now = Date.now();
  const rawSpecs: Array<[number, SemesterTerm, string, number, LetterGrade, CourseCategory]> = [
    // 2022-1 (18 earned)
    [2022, '1학기', '미분적분학1', 3, 'A', '교양필수'],
    [2022, '1학기', '일반물리학1', 3, 'B+', '교양필수'],
    [2022, '1학기', 'C프로그래밍기초', 3, 'A+', '전공필수'],
    [2022, '1학기', '창의적사고와코딩', 3, 'A', '교양필수'],
    [2022, '1학기', '글쓰기', 3, 'B+', '교양필수'],
    [2022, '1학기', '공학설계입문', 3, 'A', '전공필수'],
    // 2022-2 (18 earned)
    [2022, '2학기', '미분적분학2', 3, 'A', '교양필수'],
    [2022, '2학기', '일반물리학2', 3, 'B+', '교양필수'],
    [2022, '2학기', '회로이론1', 3, 'A+', '전공필수'],
    [2022, '2학기', '디지털논리회로', 3, 'A', '전공필수'],
    [2022, '2학기', '선형대수학', 3, 'B+', '교양선택'],
    [2022, '2학기', '현대사회와윤리', 3, 'A', '교양선택'],
    // 2023-1 (18 earned)
    [2023, '1학기', '회로이론2', 3, 'A', '전공필수'],
    [2023, '1학기', '전기자기학1', 3, 'B+', '전공필수'],
    [2023, '1학기', '공학수학1', 3, 'A', '전공필수'],
    [2023, '1학기', '기초전자실험1', 3, 'A+', '전공필수'],
    [2023, '1학기', '자료구조기초', 3, 'A', '전공선택'],
    [2023, '1학기', '경제학개론', 3, 'B+', '교양선택'],
    // 2023-2 (18 earned)
    [2023, '2학기', '전기자기학2', 3, 'B+', '전공필수'],
    [2023, '2학기', '공학수학2', 3, 'A', '전공필수'],
    [2023, '2학기', '전자회로1', 3, 'A', '전공필수'],
    [2023, '2학기', '기초전자실험2', 3, 'A+', '전공필수'],
    [2023, '2학기', '마이크로프로세서', 3, 'A', '전공선택'],
    [2023, '2학기', '과학기술과사회', 3, 'A', '교양선택'],
    // 2024-1 (15 earned + 3 F = 0 earned -> 15 earned, retake candidates: 일반물리응용 F, 전자회로2 D)
    [2024, '1학기', '일반물리응용', 3, 'F', '교양선택'],
    [2024, '1학기', '전자회로2', 3, 'D', '전공필수'],
    [2024, '1학기', '신호및시스템', 3, 'C+', '전공필수'],
    [2024, '1학기', '제어공학1', 3, 'A', '전공선택'],
    [2024, '1학기', '전력공학개론', 3, 'A', '전공선택'],
    [2024, '1학기', '반도체소자1', 3, 'B+', '전공선택'],
    // 2024-2 (18 earned)
    [2024, '2학기', '통신공학', 3, 'A', '전공선택'],
    [2024, '2학기', '디지털신호처리', 3, 'A+', '전공선택'],
    [2024, '2학기', '전력전자공학', 3, 'A', '전공선택'],
    [2024, '2학기', '임베디드시스템', 3, 'A+', '전공선택'],
    [2024, '2학기', '반도체소자2', 3, 'B+', '전공선택'],
    [2024, '2학기', '특허와지식재산', 3, 'A', '교양선택'],
    // 2025-1 (19 earned: 5x3 + 2x2 P = 19 -> Total earned = 18*5 + 15 + 19 = 124 credits exact!)
    [2025, '1학기', 'VLSI설계', 3, 'A', '전공선택'],
    [2025, '1학기', '전기기기', 3, 'A', '전공선택'],
    [2025, '1학기', '컴퓨터네트워크', 3, 'A+', '전공선택'],
    [2025, '1학기', '인공지능개론', 3, 'A', '전공선택'],
    [2025, '1학기', '캡스톤디자인1', 3, 'A+', '전공필수'],
    [2025, '1학기', '사회봉사', 2, 'P', '교양선택'],
    [2025, '1학기', '진로탐색세미나', 2, 'P', '교양선택'],
  ];

  const courses: PersonalCourseRecord[] = rawSpecs.map(
    ([academicYear, semester, courseName, credits, grade, courseCategory], idx) => ({
      id: `demo-c-${idx + 1}`,
      academicYear,
      semester,
      courseName,
      credits,
      grade,
      courseCategory,
      gradeStatus: 'confirmed',
      createdAt: now - (rawSpecs.length - idx) * 1000,
      updatedAt: now - (rawSpecs.length - idx) * 1000,
    })
  );

  return {
    schemaVersion: '1.0.0',
    profile: {
      targetGpa: 3.8,
      graduationTargetCredits: 130,
      majorTargetCredits: 65,
      geTargetCredits: 30,
      activeAcademicYear: 2026,
      activeSemester: '2학기',
      campus: 'jukjeon',
      department: '전자전기공학과',
      admissionYear: 2022,
      expectedGraduationTerm: '2027-02',
      isTransferOrChangeMajor: false,
      isOnLeave: false,
      isEarlyGraduation: false,
      hasQualifyingEnglishScore: true,
      englishCourseStatus: 'not_taken',
      updatedAt: now,
    },
    courses,
    timetable: [
      {
        id: 'demo-tt1',
        academicYear: 2026,
        semester: '2학기',
        courseName: '캡스톤디자인2',
        dayOfWeek: '월',
        startTime: '10:00',
        endTime: '12:00',
        room: '제2공학관 301호',
      },
      {
        id: 'demo-tt2',
        academicYear: 2026,
        semester: '2학기',
        courseName: '고급전력전자',
        dayOfWeek: '수',
        startTime: '13:30',
        endTime: '15:00',
        room: '제2공학관 215호',
      },
    ],
    tasks: [
      {
        id: 'demo-t1',
        title: '캡스톤디자인2 최종 발표 자료 제출',
        kind: 'assignment',
        courseName: '캡스톤디자인2',
        dueDate: '2026-12-10',
        priority: 'high',
        completed: false,
        createdAt: now,
      },
    ],
    noticeStates: {
      'notice-eee-abeek-waiver': 'unknown',
      'notice-eee-english-exemption': 'not_submitted',
    },
    auditLog: [],
  };
}
