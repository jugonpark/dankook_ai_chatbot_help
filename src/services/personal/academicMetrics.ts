import type {
  CourseCategory,
  DayOfWeekKo,
  PersonalAcademicProfile,
  PersonalCourseRecord,
  PersonalTaskItem,
  SemesterTerm,
  TimetableEntry,
} from '../../types/personal';
import {
  GRADE_POINTS,
  RETAKE_ELIGIBLE_GRADES,
  roundGpa,
} from '../gpaCalculator';

const SEMESTER_ORDER: Record<SemesterTerm, number> = {
  '1학기': 1,
  '여름계절학기': 2,
  '2학기': 3,
  '겨울계절학기': 4,
};

export interface SemesterMetrics {
  key: string; // e.g. "2026-1학기"
  academicYear: number;
  semester: SemesterTerm;
  semesterGpa: number | null; // null when gpaCredits === 0 (distinguished from 0.00!)
  cumulativeGpaAtTerm: number | null;
  gpaCredits: number;
  earnedCredits: number;
  passCredits: number;
  courses: PersonalCourseRecord[];
}

export interface PersonalAcademicSummary {
  // Confirmed actual records only
  cumulativeGpa: number | null;
  majorGpa: number | null;
  rawTotalQualityPoints: number; // Unrounded Σ(gradePoint * credits) for exact downstream math
  gpaCredits: number;
  majorGpaCredits: number;
  earnedCredits: number;
  passCredits: number;
  waivedCredits: number;
  // Separate projection including 'expected' simulation courses
  cumulativeGpaWithExpected: number | null;
  expectedCourseCount: number;
  // Breakdowns
  categoryCredits: Record<CourseCategory, number>;
  semesterSummaries: SemesterMetrics[];
  retakeCandidates: PersonalCourseRecord[];
  supersededCourseIds: string[];
  // User-target graduation progress (never official graduation certification)
  graduationProgress: {
    targetCredits: number | null;
    earnedCredits: number;
    remainingCredits: number | null;
    percent: number | null;
    isUserTarget: true;
  };
  targetGpaAnalysis: {
    targetGpa: number;
    remainingCredits: number;
    requiredGpa: number;
    achievable: boolean;
    message: string;
  } | null;
}

function sortCoursesChronologically(courses: PersonalCourseRecord[]): PersonalCourseRecord[] {
  return [...courses].sort(
    (a, b) =>
      a.academicYear - b.academicYear ||
      SEMESTER_ORDER[a.semester] - SEMESTER_ORDER[b.semester] ||
      a.createdAt - b.createdAt
  );
}

/**
 * Computes exact, unrounded-accumulation GPA & credit summaries from personal course records.
 * - Never averages already-rounded semester GPAs.
 * - Distinguishes confirmed vs expected vs enrolled vs waived courses.
 * - Handles retakeOf accurately: superseded old course is excluded from GPA & earned credits
 *   (so F->A adds earned credits, while C+->A keeps earned credits unchanged).
 * - Returns `null` (산정 불가) when gpaCredits === 0 instead of misleading `0.00`.
 */
export function computePersonalAcademicSummary(
  courses: PersonalCourseRecord[],
  profile: PersonalAcademicProfile
): PersonalAcademicSummary {
  const sorted = sortCoursesChronologically(courses);

  // Identify old courses superseded by a confirmed retake
  const confirmedRetakeSuperseded = new Set<string>();
  for (const c of sorted) {
    if (c.gradeStatus === 'confirmed' && c.retakeOf) {
      confirmedRetakeSuperseded.add(c.retakeOf);
    }
  }

  // Also track courses superseded when expected courses are included
  const allRetakeSuperseded = new Set<string>(confirmedRetakeSuperseded);
  for (const c of sorted) {
    if (c.gradeStatus === 'expected' && c.retakeOf) {
      allRetakeSuperseded.add(c.retakeOf);
    }
  }

  let totalQualityPoints = 0;
  let totalGpaCredits = 0;
  let totalEarnedCredits = 0;
  let totalPassCredits = 0;
  let totalWaivedCredits = 0;

  let majorQualityPoints = 0;
  let majorGpaCredits = 0;

  const categoryCredits: Record<CourseCategory, number> = {
    전공필수: 0,
    전공선택: 0,
    교양필수: 0,
    교양선택: 0,
    기타: 0,
    미분류: 0,
  };

  // Group by semester for trend chart (confirmed courses only for actual GPA trend)
  const termMap = new Map<string, PersonalCourseRecord[]>();
  for (const c of sorted) {
    const key = `${c.academicYear}-${c.semester}`;
    const list = termMap.get(key) ?? [];
    list.push(c);
    termMap.set(key, list);
  }

  const semesterSummaries: SemesterMetrics[] = [];
  let runningQualityPoints = 0;
  let runningGpaCredits = 0;

  for (const [key, termCourses] of termMap.entries()) {
    let termQP = 0;
    let termGpaCr = 0;
    let termEarned = 0;
    let termPass = 0;

    for (const c of termCourses) {
      if (c.gradeStatus === 'waived') {
        totalWaivedCredits += c.credits;
        continue;
      }
      if (c.gradeStatus !== 'confirmed') continue;
      if (confirmedRetakeSuperseded.has(c.id)) continue;

      if (c.grade === 'P') {
        termEarned += c.credits;
        termPass += c.credits;
        totalEarnedCredits += c.credits;
        totalPassCredits += c.credits;
        categoryCredits[c.courseCategory] += c.credits;
      } else if (c.grade === 'NP') {
        // Neither GPA nor earned credits
      } else {
        const pt = GRADE_POINTS[c.grade];
        termQP += pt * c.credits;
        termGpaCr += c.credits;
        totalQualityPoints += pt * c.credits;
        totalGpaCredits += c.credits;
        runningQualityPoints += pt * c.credits;
        runningGpaCredits += c.credits;

        if (c.grade === 'F') {
          // F affects GPA denominator but yields 0 earned credits
        } else {
          termEarned += c.credits;
          totalEarnedCredits += c.credits;
          categoryCredits[c.courseCategory] += c.credits;
        }

        if (c.courseCategory === '전공필수' || c.courseCategory === '전공선택') {
          majorQualityPoints += pt * c.credits;
          majorGpaCredits += c.credits;
        }
      }
    }

    semesterSummaries.push({
      key,
      academicYear: termCourses[0].academicYear,
      semester: termCourses[0].semester,
      semesterGpa: termGpaCr > 0 ? roundGpa(termQP / termGpaCr) : null,
      cumulativeGpaAtTerm:
        runningGpaCredits > 0 ? roundGpa(runningQualityPoints / runningGpaCredits) : null,
      gpaCredits: termGpaCr,
      earnedCredits: termEarned,
      passCredits: termPass,
      courses: termCourses,
    });
  }

  // Separate projection including 'expected' simulation courses
  let projQP = 0;
  let projGpaCr = 0;
  let expectedCourseCount = 0;
  for (const c of sorted) {
    if (c.gradeStatus === 'expected') expectedCourseCount++;
    if (c.gradeStatus !== 'confirmed' && c.gradeStatus !== 'expected') continue;
    if (allRetakeSuperseded.has(c.id)) continue;
    if (c.grade === 'P' || c.grade === 'NP') continue;
    projQP += GRADE_POINTS[c.grade] * c.credits;
    projGpaCr += c.credits;
  }

  const cumulativeGpa = totalGpaCredits > 0 ? roundGpa(totalQualityPoints / totalGpaCredits) : null;
  const majorGpa = majorGpaCredits > 0 ? roundGpa(majorQualityPoints / majorGpaCredits) : null;
  const cumulativeGpaWithExpected = projGpaCr > 0 ? roundGpa(projQP / projGpaCr) : null;

  // Retake candidates: confirmed courses with grade <= C+ not already retaken
  const retakeCandidates = sorted.filter(
    (c) =>
      c.gradeStatus === 'confirmed' &&
      !confirmedRetakeSuperseded.has(c.id) &&
      RETAKE_ELIGIBLE_GRADES.includes(c.grade)
  );

  // User-set graduation progress (null if user hasn't set a target)
  const targetCredits = profile.graduationTargetCredits;
  const remainingCredits =
    targetCredits !== null ? Math.max(0, targetCredits - totalEarnedCredits) : null;
  const percent =
    targetCredits !== null && targetCredits > 0
      ? Math.min(100, Math.round((totalEarnedCredits / targetCredits) * 100))
      : null;

  // Target GPA analysis using RAW unrounded quality points (zero rounding drift!)
  let targetGpaAnalysis: PersonalAcademicSummary['targetGpaAnalysis'] = null;
  if (
    profile.targetGpa !== null &&
    cumulativeGpa !== null &&
    totalGpaCredits > 0 &&
    remainingCredits !== null &&
    remainingCredits > 0
  ) {
    const res = calculateRequiredGradeFromRawQP(
      totalQualityPoints,
      totalGpaCredits,
      profile.targetGpa,
      remainingCredits
    );
    targetGpaAnalysis = {
      targetGpa: profile.targetGpa,
      remainingCredits,
      ...res,
    };
  }

  return {
    cumulativeGpa,
    majorGpa,
    rawTotalQualityPoints: totalQualityPoints,
    gpaCredits: totalGpaCredits,
    majorGpaCredits,
    earnedCredits: totalEarnedCredits,
    passCredits: totalPassCredits,
    waivedCredits: totalWaivedCredits,
    cumulativeGpaWithExpected,
    expectedCourseCount,
    categoryCredits,
    semesterSummaries,
    retakeCandidates,
    supersededCourseIds: Array.from(confirmedRetakeSuperseded),
    graduationProgress: {
      targetCredits,
      earnedCredits: totalEarnedCredits,
      remainingCredits,
      percent,
      isUserTarget: true,
    },
    targetGpaAnalysis,
  };
}

/** Detects overlapping time intervals on the same dayOfWeek within a timetable */
export function detectTimetableConflicts(
  entries: TimetableEntry[]
): Array<{ a: TimetableEntry; b: TimetableEntry }> {
  const toMin = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const conflicts: Array<{ a: TimetableEntry; b: TimetableEntry }> = [];
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i];
      const b = entries[j];
      if (a.dayOfWeek !== b.dayOfWeek) continue;
      if (a.academicYear !== b.academicYear || a.semester !== b.semester) continue;
      if (toMin(a.startTime) < toMin(b.endTime) && toMin(b.startTime) < toMin(a.endTime)) {
        conflicts.push({ a, b });
      }
    }
  }
  return conflicts;
}

const DAY_INDEX_MAP: Record<number, DayOfWeekKo> = {
  1: '월',
  2: '화',
  3: '수',
  4: '목',
  5: '금',
  6: '토',
};

/**
 * Computes required average GPA over remainingCredits using RAW unrounded quality points
 * so cumulative rounding never distorts the target threshold.
 */
export function calculateRequiredGradeFromRawQP(
  rawQualityPoints: number,
  currentGpaCredits: number,
  targetGpa: number,
  remainingCredits: number
): { requiredGpa: number; achievable: boolean; message: string } {
  if (remainingCredits <= 0) {
    return {
      requiredGpa: 0,
      achievable: false,
      message: '남은 평점반영 학점을 1학점 이상 입력해 주세요.',
    };
  }
  const totalCredits = currentGpaCredits + remainingCredits;
  const neededPoints = targetGpa * totalCredits - rawQualityPoints;
  const requiredGpa = roundGpa(neededPoints / remainingCredits);
  if (requiredGpa > 4.5) {
    return {
      requiredGpa,
      achievable: false,
      message: `남은 ${remainingCredits}학점만으로 목표 평점 ${targetGpa.toFixed(2)} 달성은 어렵습니다 (필요 평점 ${requiredGpa.toFixed(2)} > 4.50). 재수강이나 학점포기를 함께 검토해 보세요.`,
    };
  }
  if (requiredGpa <= 0) {
    return {
      requiredGpa: 0,
      achievable: true,
      message: `현재 원시 평점합계 기준으로 이미 목표 평점(${targetGpa.toFixed(2)}) 달성 구간입니다.`,
    };
  }
  return {
    requiredGpa,
    achievable: true,
    message: `남은 ${remainingCredits}학점에서 평균 ${requiredGpa.toFixed(2)} 이상 취득하면 목표 평점 ${targetGpa.toFixed(2)} 달성이 가능합니다.`,
  };
}

/** Filters timetable entries to the explicitly configured active term (if set) */
export function filterTimetableByActiveTerm(
  entries: TimetableEntry[],
  activeTerm?: { activeAcademicYear?: number | null; activeSemester?: SemesterTerm | null }
): TimetableEntry[] {
  if (!activeTerm?.activeAcademicYear || !activeTerm?.activeSemester) {
    return entries;
  }
  return entries.filter(
    (e) =>
      e.academicYear === activeTerm.activeAcademicYear &&
      e.semester === activeTerm.activeSemester
  );
}

/** Returns the next upcoming class for today based on local clock and optional active term */
export function getNextClassToday(
  entries: TimetableEntry[],
  now = new Date(),
  activeTerm?: { activeAcademicYear?: number | null; activeSemester?: SemesterTerm | null }
): TimetableEntry | null {
  const dayKo = DAY_INDEX_MAP[now.getDay()];
  if (!dayKo) return null;
  const scoped = filterTimetableByActiveTerm(entries, activeTerm);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const toMin = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const todayClasses = scoped
    .filter((e) => e.dayOfWeek === dayKo && toMin(e.startTime) >= nowMin)
    .sort((a, b) => toMin(a.startTime) - toMin(b.startTime));
  return todayClasses[0] ?? null;
}

/** Builds RFC 5545 .ics calendar string for personal tasks/assignments/exams */
export function buildPersonalTasksIcs(tasks: PersonalTaskItem[]): string {
  const esc = (s: string) =>
    s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DAN:IT//Personal Academic Schedule//KO',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:단잇(DAN:IT) 개인 과제·시험 일정',
  ];
  for (const t of tasks) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.dueDate)) continue;
    const dt = t.dueDate.replace(/-/g, '');
    const nextD = new Date(`${t.dueDate}T00:00:00Z`);
    nextD.setUTCDate(nextD.getUTCDate() + 1);
    const dtEnd = nextD.toISOString().slice(0, 10).replace(/-/g, '');
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${t.id}@danit-personal`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART;VALUE=DATE:${dt}`);
    lines.push(`DTEND;VALUE=DATE:${dtEnd}`);
    lines.push(`SUMMARY:${esc(t.courseName ? `[${t.courseName}] ${t.title}` : t.title)}`);
    lines.push(`DESCRIPTION:${esc(`구분: ${t.kind} / 우선순위: ${t.priority}`)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
