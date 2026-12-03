/**
 * DKU GPA & Academic Rule Simulator Engine (Pure Functions)
 *
 * Strictly grounded in:
 * - 학칙 시행세칙 제12조 (4.5 grade scale: A+ 4.5, A 4.0, B+ 3.5, B 3.0, C+ 2.5, C 2.0, D+ 1.5, D 1.0, F 0.0)
 * - 학칙 시행세칙 제7조 (동일과목 재수강: C+ 이하만 가능, 한 학기 최대 6학점, 재수강 최고 성적 A(4.0) 이하, 기존 성적 삭제)
 * - 학칙 시행세칙 제7조의3 (학점포기: 4개 학기 이상 이수 재학생, 졸업 시까지 최대 6학점, W 표기 및 평점 미반영, 의·치·약·졸업유예 제외)
 */

export type LetterGrade = 'A+' | 'A' | 'B+' | 'B' | 'C+' | 'C' | 'D+' | 'D' | 'F' | 'P' | 'NP';

export const GRADE_POINTS: Record<Exclude<LetterGrade, 'P' | 'NP'>, number> = {
  'A+': 4.5,
  A: 4.0,
  'B+': 3.5,
  B: 3.0,
  'C+': 2.5,
  C: 2.0,
  'D+': 1.5,
  D: 1.0,
  F: 0.0,
};

export const RETAKE_ELIGIBLE_GRADES: LetterGrade[] = ['C+', 'C', 'D+', 'D', 'F'];
export const RETAKE_MAX_GRADE_POINT = 4.0; // 학칙 시행세칙 제7조 제3항: A 이하
export const RETAKE_MAX_CREDITS_PER_SEMESTER = 6; // 학칙 시행세칙 제7조 제2항
export const WAIVER_MAX_TOTAL_CREDITS = 6; // 학칙 시행세칙 제7조의3 제1항
export const WAIVER_MIN_SEMESTERS = 4; // 학칙 시행세칙 제7조의3 제2항

export interface CourseItem {
  id: string;
  name: string;
  credits: number;
  grade: LetterGrade;
  isMajor?: boolean;
}

export interface GpaSummary {
  gpa: number;
  gpaCredits: number; // Denominator (excludes P/NP)
  earnedCredits: number; // Includes P, excludes F/NP
  passCredits: number;
  totalQualityPoints: number;
}

export interface RetakeAction {
  courseId: string;
  targetGrade: Exclude<LetterGrade, 'P' | 'NP'>;
}

export interface RetakeSimulationOutput {
  before: GpaSummary;
  after: GpaSummary;
  deltaGpa: number;
  retakeCreditsUsed: number;
  warnings: string[];
  appliedCappedGrades: Array<{ courseName: string; requested: LetterGrade; applied: LetterGrade }>;
}

export interface WaiverSimulationOutput {
  before: GpaSummary;
  after: GpaSummary;
  deltaGpa: number;
  waivedCredits: number;
  warnings: string[];
  eligible: boolean;
}

export function roundGpa(val: number): number {
  return Math.round(val * 100) / 100;
}

export function calculateGpa(courses: CourseItem[]): GpaSummary {
  let gpaCredits = 0;
  let earnedCredits = 0;
  let passCredits = 0;
  let totalPoints = 0;

  for (const c of courses) {
    if (c.credits <= 0) continue;
    if (c.grade === 'P') {
      earnedCredits += c.credits;
      passCredits += c.credits;
    } else if (c.grade === 'NP') {
      // Neither GPA nor earned credits
    } else {
      const pt = GRADE_POINTS[c.grade];
      gpaCredits += c.credits;
      totalPoints += pt * c.credits;
      if (c.grade !== 'F') {
        earnedCredits += c.credits;
      }
    }
  }

  return {
    gpa: gpaCredits > 0 ? roundGpa(totalPoints / gpaCredits) : 0,
    gpaCredits,
    earnedCredits,
    passCredits,
    totalQualityPoints: roundGpa(totalPoints),
  };
}

export function calculateNextSemesterGpa(
  currentGpa: number,
  currentGpaCredits: number,
  nextCourses: CourseItem[]
): { projectedGpa: number; semesterGpa: number; totalGpaCredits: number; addedEarnedCredits: number } {
  const sem = calculateGpa(nextCourses);
  const totalCredits = currentGpaCredits + sem.gpaCredits;
  const totalPoints = currentGpa * currentGpaCredits + sem.totalQualityPoints;
  return {
    projectedGpa: totalCredits > 0 ? roundGpa(totalPoints / totalCredits) : 0,
    semesterGpa: sem.gpa,
    totalGpaCredits: totalCredits,
    addedEarnedCredits: sem.earnedCredits,
  };
}

export function calculateRequiredGradeForTarget(
  currentGpa: number,
  currentGpaCredits: number,
  targetGpa: number,
  remainingGpaCredits: number
): { requiredGpa: number; achievable: boolean; message: string } {
  if (remainingGpaCredits <= 0) {
    return {
      requiredGpa: 0,
      achievable: currentGpa >= targetGpa,
      message: '남은 평점 반영 학점이 0학점입니다.',
    };
  }
  const neededPoints = targetGpa * (currentGpaCredits + remainingGpaCredits) - currentGpa * currentGpaCredits;
  const required = roundGpa(neededPoints / remainingGpaCredits);

  if (required <= 0) {
    return {
      requiredGpa: 0,
      achievable: true,
      message: '현재 평점만으로 이미 목표 평점을 달성했습니다.',
    };
  }
  if (required > 4.5) {
    return {
      requiredGpa: required,
      achievable: false,
      message: `남은 ${remainingGpaCredits}학점에서 평균 ${required.toFixed(2)}가 필요하여(만점 4.5 초과) 단순 추가 수강만으로는 달성이 어렵습니다. 재수강 또는 학점포기를 함께 검토해 보세요.`,
    };
  }
  return {
    requiredGpa: required,
    achievable: true,
    message: `남은 ${remainingGpaCredits}학점에서 평균 ${required.toFixed(2)} 이상을 취득하면 목표 평점 ${targetGpa.toFixed(2)}에 도달합니다.`,
  };
}

/**
 * Simulates DKU Retake rules (학칙 시행세칙 제7조):
 * - Eligible only for C+ (2.5) or below
 * - Max 6 credits per semester (warning if exceeded)
 * - Max retake grade capped at A (4.0) (A+ is automatically capped to A)
 * - Old grade is deleted and replaced by new grade
 * - Graduation-deferred students (학사학위취득유예자) are ineligible
 */
export function simulateRetake(
  courses: CourseItem[],
  actions: RetakeAction[],
  options: { isGraduationDeferred?: boolean } = {}
): RetakeSimulationOutput {
  const before = calculateGpa(courses);
  const warnings: string[] = [];
  const appliedCappedGrades: Array<{ courseName: string; requested: LetterGrade; applied: LetterGrade }> = [];

  if (options.isGraduationDeferred) {
    warnings.push('학칙 시행세칙 제7조 제1항에 따라 학사학위취득유예자는 동일과목 재수강이 불가합니다.');
    return {
      before,
      after: before,
      deltaGpa: 0,
      retakeCreditsUsed: 0,
      warnings,
      appliedCappedGrades,
    };
  }

  const actionMap = new Map(actions.map((a) => [a.courseId, a]));
  let retakeCreditsUsed = 0;

  const updated: CourseItem[] = courses.map((c) => {
    const act = actionMap.get(c.id);
    if (!act) return c;

    if (!RETAKE_ELIGIBLE_GRADES.includes(c.grade)) {
      warnings.push(
        `'${c.name}'(${c.grade})은 C+ 이하 과목이 아니므로 학칙 시행세칙 제7조에 따라 재수강 대상에서 제외되었습니다.`
      );
      return c;
    }

    retakeCreditsUsed += c.credits;
    let finalGrade: LetterGrade = act.targetGrade;
    if (act.targetGrade === 'A+') {
      finalGrade = 'A';
      appliedCappedGrades.push({ courseName: c.name, requested: 'A+', applied: 'A' });
      warnings.push(
        `'${c.name}'의 목표 성적 A+는 학칙 시행세칙 제7조 제3항(재수강 최고 성적 A 이하)에 따라 A(4.0)로 자동 보정되었습니다.`
      );
    }
    return { ...c, grade: finalGrade };
  });

  if (retakeCreditsUsed > RETAKE_MAX_CREDITS_PER_SEMESTER) {
    warnings.push(
      `선택한 재수강 학점(${retakeCreditsUsed}학점)이 한 학기 최대 재수강 신청 한도(6학점, 제7조 제2항)를 초과합니다. 여러 학기에 나누어 신청해야 합니다.`
    );
  }

  const after = calculateGpa(updated);
  return {
    before,
    after,
    deltaGpa: roundGpa(after.gpa - before.gpa),
    retakeCreditsUsed,
    warnings,
    appliedCappedGrades,
  };
}

/**
 * Simulates DKU Credit Waiver rules (학칙 시행세칙 제7조의3):
 * - Requires 4+ completed semesters
 * - Max 6 credits total until graduation
 * - Ineligible: 의과대학, 치과대학, 약학대학, 학사학위취득유예학생
 * - Waived courses marked W: excluded from BOTH GPA and earned credits
 */
export function simulateCreditWaiver(
  courses: CourseItem[],
  waiveCourseIds: string[],
  options: {
    completedSemesters: number;
    previouslyWaivedCredits?: number;
    isExcludedCollege?: boolean; // 의·치·약
    isGraduationDeferred?: boolean;
  }
): WaiverSimulationOutput {
  const before = calculateGpa(courses);
  const warnings: string[] = [];
  const prevUsed = options.previouslyWaivedCredits ?? 0;

  if (options.isExcludedCollege) {
    warnings.push('학칙 시행세칙 제7조의3 제4항에 따라 의과대학·치과대학·약학대학 학생은 학점포기가 불가합니다.');
    return { before, after: before, deltaGpa: 0, waivedCredits: 0, warnings, eligible: false };
  }
  if (options.isGraduationDeferred) {
    warnings.push('학칙 시행세칙 제7조의3 제4항에 따라 학사학위취득유예학생은 학점포기가 불가합니다.');
    return { before, after: before, deltaGpa: 0, waivedCredits: 0, warnings, eligible: false };
  }
  if (options.completedSemesters < WAIVER_MIN_SEMESTERS) {
    warnings.push(
      `학칙 시행세칙 제7조의3 제2항에 따라 4개 학기 이상 이수한 재학생만 신청 가능합니다 (현재 ${options.completedSemesters}학기).`
    );
    return { before, after: before, deltaGpa: 0, waivedCredits: 0, warnings, eligible: false };
  }

  const waiveSet = new Set(waiveCourseIds);
  let waivedCredits = 0;
  const remaining: CourseItem[] = [];

  for (const c of courses) {
    if (waiveSet.has(c.id)) {
      waivedCredits += c.credits;
    } else {
      remaining.push(c);
    }
  }

  if (prevUsed + waivedCredits > WAIVER_MAX_TOTAL_CREDITS) {
    warnings.push(
      `누적 포기 학점(${prevUsed + waivedCredits}학점)이 졸업 시까지 최대 한도(6학점, 제7조의3 제1항)를 초과합니다.`
    );
  }

  if (waivedCredits > 0) {
    warnings.push(
      `포기한 ${waivedCredits}학점은 성적증명서에 W로 표기되며 평점과 취득학점에서 모두 제외됩니다. 졸업요구학점 부족 여부를 반드시 확인하세요.`
    );
  }

  const after = calculateGpa(remaining);
  return {
    before,
    after,
    deltaGpa: roundGpa(after.gpa - before.gpa),
    waivedCredits,
    warnings,
    eligible: true,
  };
}
