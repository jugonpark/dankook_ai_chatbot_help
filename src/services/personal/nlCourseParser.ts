import type {
  CourseCategory,
  GradeStatus,
  PersonalCourseRecord,
  SemesterTerm,
} from '../../types/personal';
import type { LetterGrade } from '../gpaCalculator';

export interface ParsedCourseDraft {
  academicYear: number;
  semester: SemesterTerm;
  courseName: string;
  credits: number;
  grade: LetterGrade;
  courseCategory: CourseCategory;
  gradeStatus: GradeStatus;
}

export interface NLCourseParseResult {
  intent: 'add' | 'update' | 'delete' | 'none';
  academicYear: number | null;
  semester: SemesterTerm | null;
  missingSemester: boolean;
  courses: ParsedCourseDraft[];
  targetCourseName?: string;
  updatedGrade?: LetterGrade;
  updatedStatus?: GradeStatus;
  errors: string[];
}

const VALID_GRADES = new Set<string>(['A+', 'A', 'B+', 'B', 'C+', 'C', 'D+', 'D', 'F', 'P', 'NP']);

function parseSemesterHeader(text: string): { year: number | null; semester: SemesterTerm | null } {
  const yearMatch = text.match(/(20\d{2})\s*년?/);
  const year = yearMatch ? Number(yearMatch[1]) : null;

  let semester: SemesterTerm | null = null;
  if (/여름\s*계절(?:학기)?/.test(text)) semester = '여름계절학기';
  else if (/겨울\s*계절(?:학기)?/.test(text)) semester = '겨울계절학기';
  else if (/1\s*학기/.test(text)) semester = '1학기';
  else if (/2\s*학기/.test(text)) semester = '2학기';

  return { year, semester };
}

function parseCategory(text: string): CourseCategory {
  if (/전공\s*필수|전필/.test(text)) return '전공필수';
  if (/전공\s*선택|전선|전공/.test(text)) return '전공선택';
  if (/교양\s*필수|교필/.test(text)) return '교양필수';
  if (/교양\s*선택|교선|교양/.test(text)) return '교양선택';
  if (/기타/.test(text)) return '기타';
  return '미분류';
}

function parseGradeStatus(text: string): GradeStatus {
  if (/학점\s*포기|포기\s*처리|W\s*처리/.test(text)) return 'waived';
  if (/예상\s*(?:성적|학점)|시뮬/.test(text)) return 'expected';
  if (/수강\s*중/.test(text)) return 'enrolled';
  return 'confirmed';
}

function normalizeGradeToken(raw: string): LetterGrade | null {
  const upper = raw.trim().toUpperCase().replace(/0$/, '');
  if (VALID_GRADES.has(upper)) return upper as LetterGrade;
  return null;
}

const ADD_TRIGGER_RE = /(?:등록|추가|입력|저장|기록)(?:해\s*줘|해줘|해\s*주세요|해주세요|할게|하자|해)?$/;
const UPDATE_TRIGGER_RE = /(?:수정|변경|바꿔|고쳐)(?:해\s*줘|해줘|해\s*주세요|해주세요|해)?/;
const DELETE_TRIGGER_RE = /(?:삭제|지워|제거)(?:해\s*줘|해줘|해\s*주세요|해주세요|해)?/;

/**
 * Deterministic Korean natural-language course/grade parser.
 * Never fabricates missing course names, credits, semesters, or grades.
 */
export function parseNaturalLanguageCourseCommand(rawQuery: string): NLCourseParseResult {
  const query = rawQuery.trim();
  // Never hijack timetable or task/exam commands (handled by nlScheduleParser)
  if (/시간표|과제|중간고사|기말고사|개인\s*일정/.test(query)) {
    return {
      intent: 'none',
      academicYear: null,
      semester: null,
      missingSemester: false,
      courses: [],
      errors: [],
    };
  }
  const { year, semester } = parseSemesterHeader(query);
  const globalStatus = parseGradeStatus(query);

  // 1. Delete command: e.g. "전자회로 성적 삭제해줘"
  if (DELETE_TRIGGER_RE.test(query) && !/학점포기/.test(query) && !/전체\s*(?:개인\s*)?데이터/.test(query)) {
    const cleaned = query
      .replace(/20\d{2}\s*년?/g, '')
      .replace(/(?:여름|겨울)?\s*계절학기|[12]\s*학기/g, '')
      .replace(/(?:과목|성적|기록)?\s*(?:삭제|지워|제거).*$/g, '')
      .replace(/내\s+/g, '')
      .trim();
    if (cleaned.length >= 2) {
      return {
        intent: 'delete',
        academicYear: year,
        semester,
        missingSemester: false,
        courses: [],
        targetCourseName: cleaned,
        errors: [],
      };
    }
  }

  // 2. Update command: e.g. "전자회로 성적 A로 수정해줘", "전자회로 학점포기 처리해줘"
  if (UPDATE_TRIGGER_RE.test(query) && !/,/.test(query)) {
    const gradeMatch = query.match(/(?:성적(?:을|은)?\s*)?(A\+|A0?|B\+|B0?|C\+|C0?|D\+|D0?|F|NP|P)\s*(?:로|으로)/i);
    const updatedGrade = gradeMatch ? normalizeGradeToken(gradeMatch[1]) ?? undefined : undefined;
    const updatedStatus = /학점\s*포기|포기/.test(query)
      ? 'waived'
      : /예상/.test(query)
        ? 'expected'
        : /확정/.test(query)
          ? 'confirmed'
          : undefined;
    const targetName = query
      .replace(/20\d{2}\s*년?/g, '')
      .replace(/(?:여름|겨울)?\s*계절학기|[12]\s*학기/g, '')
      .replace(/\s*(?:성적|학점|점수|을|를).*$/g, '')
      .replace(/\s+(?:A\+|A0?|B\+|B0?|C\+|C0?|D\+|D0?|F|NP|P)\s*(?:로|으로).*$/i, '')
      .replace(/내\s+/g, '')
      .trim();

    if (targetName.length >= 2 && (updatedGrade || updatedStatus)) {
      return {
        intent: 'update',
        academicYear: year,
        semester,
        missingSemester: false,
        courses: [],
        targetCourseName: targetName,
        updatedGrade,
        updatedStatus,
        errors: [],
      };
    }
  }

  // 3. Add command (single, comma-separated batch, or multi-line)
  const hasCreditAndGradeCue = /\d+(?:\.\d+)?\s*학점/.test(query) && (ADD_TRIGGER_RE.test(query) || /등록|추가|입력|저장/.test(query));
  if (!hasCreditAndGradeCue) {
    return {
      intent: 'none',
      academicYear: year,
      semester,
      missingSemester: false,
      courses: [],
      errors: [],
    };
  }

  const errors: string[] = [];
  const courses: ParsedCourseDraft[] = [];

  // Strip leading year/semester prefix and trailing action verb
  const body = query
    .replace(/20\d{2}\s*년?\s*(?:(?:여름|겨울)\s*계절학기|[12]\s*학기)?/g, '')
    .replace(/(?:예상\s*성적(?:으로)?|확정\s*성적(?:으로)?)\s*/g, '')
    .replace(/(?:으로\s*)?(?:등록|추가|입력|저장|기록)(?:해\s*줘|해줘|해\s*주세요|해주세요|할게|하자|해)?[.!?\s]*$/g, '')
    .trim();

  const segments = body
    .split(/[,\n/]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const seg of segments) {
    const creditMatch = seg.match(/(-?\d+(?:\.\d+)?)\s*학점/);
    if (!creditMatch) continue;
    const credits = Number(creditMatch[1]);
    if (!Number.isFinite(credits) || credits <= 0 || credits > 12) {
      errors.push(`'${seg}'의 학점(${credits})이 유효 범위(0.5~12학점)를 벗어났습니다.`);
      continue;
    }

    const afterCredit = seg.slice((creditMatch.index ?? 0) + creditMatch[0].length).trim();
    const tokenMatch = afterCredit.match(/^([A-Za-z][+-]?0?)/);
    const grade = tokenMatch ? normalizeGradeToken(tokenMatch[1]) : null;
    if (!grade) {
      errors.push(
        `'${seg}'의 성적(${tokenMatch?.[1] ?? '미입력'})이 올바른 등급(A+~F, P, NP)이 아닙니다.`
      );
      continue;
    }

    const courseCategory = parseCategory(seg);
    const status = parseGradeStatus(seg) !== 'confirmed' ? parseGradeStatus(seg) : globalStatus;

    const rawName = seg
      .slice(0, creditMatch.index ?? 0)
      .replace(/(?:전공\s*필수|전공\s*선택|교양\s*필수|교양\s*선택|전필|전선|교필|교선|기타)/g, '')
      .replace(/^[-•·\s]+|[-•·\s]+$/g, '')
      .trim();

    if (!rawName) {
      errors.push(`'${seg}'에서 과목명을 확인할 수 없습니다.`);
      continue;
    }

    courses.push({
      academicYear: year ?? 0,
      semester: semester ?? '1학기',
      courseName: rawName,
      credits,
      grade,
      courseCategory,
      gradeStatus: status,
    });
  }

  const missingSemester = year === null || semester === null;
  return {
    intent: 'add',
    academicYear: year,
    semester,
    missingSemester,
    courses: missingSemester ? [] : courses,
    errors,
  };
}
