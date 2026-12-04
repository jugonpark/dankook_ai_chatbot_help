import type {
  CourseCategory,
  GradeStatus,
  PersonalCourseRecord,
  SemesterTerm,
} from '../../types/personal';
import type { LetterGrade } from '../gpaCalculator';
import { findPotentialRetakeCandidates, normalizeCourseKey } from './personalDb';

export interface BulkImportedCourseRow {
  rowId: string;
  selected: boolean;
  academicYear: number | null;
  semester: SemesterTerm | null;
  courseName: string;
  credits: number | null;
  grade: LetterGrade | null;
  courseCategory: CourseCategory;
  gradeStatus: GradeStatus;
  isDuplicate: boolean;
  potentialRetakeOfId?: string;
  potentialRetakeLabel?: string;
  linkAsRetake: boolean; // Must be explicitly checked by user (never auto-confirmed silently!)
  issues: string[];
}

export interface BulkImportParseResult {
  formatDetected: 'tsv' | 'csv' | 'multiline_text';
  rows: BulkImportedCourseRow[];
  skippedLines: string[];
}

const VALID_GRADES = new Set<string>(['A+', 'A', 'B+', 'B', 'C+', 'C', 'D+', 'D', 'F', 'P', 'NP']);

function parseSemesterFromText(text: string): { year: number | null; semester: SemesterTerm | null } {
  const yMatch = text.match(/(20\d{2})\s*년?/);
  const year = yMatch ? Number(yMatch[1]) : null;
  let semester: SemesterTerm | null = null;
  if (/여름\s*계절(?:학기)?/.test(text)) semester = '여름계절학기';
  else if (/겨울\s*계절(?:학기)?/.test(text)) semester = '겨울계절학기';
  else if (/1\s*학기/.test(text)) semester = '1학기';
  else if (/2\s*학기/.test(text)) semester = '2학기';
  return { year, semester };
}

function parseCategoryFromText(text: string): CourseCategory {
  if (/전공\s*필수|전필/.test(text)) return '전공필수';
  if (/전공\s*선택|전선|전공/.test(text)) return '전공선택';
  if (/교양\s*필수|교필/.test(text)) return '교양필수';
  if (/교양\s*선택|교선|교양/.test(text)) return '교양선택';
  if (/기타/.test(text)) return '기타';
  return '미분류';
}

function parseStatusFromText(text: string): GradeStatus {
  if (/학점\s*포기|포기|W\b/i.test(text)) return 'waived';
  if (/예상|시뮬/.test(text)) return 'expected';
  if (/수강\s*중/.test(text)) return 'enrolled';
  return 'confirmed';
}

function normalizeGrade(raw: string): LetterGrade | null {
  const clean = raw.trim().toUpperCase().replace(/0$/, '');
  return VALID_GRADES.has(clean) ? (clean as LetterGrade) : null;
}

/**
 * Parses bulk transcript pastes (plain text, multi-line lists, TSV, CSV, semester-grouped blocks).
 * Never fabricates missing year/semester/credits/grades — surfaces issues for editable preview.
 */
export function parseBulkGradeText(
  rawText: string,
  existingCourses: PersonalCourseRecord[]
): BulkImportParseResult {
  const lines = rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const hasTabs = lines.some((l) => l.includes('\t'));
  const hasCsvCommas = !hasTabs && lines.some((l) => l.split(',').length >= 4);
  const formatDetected: BulkImportParseResult['formatDetected'] = hasTabs
    ? 'tsv'
    : hasCsvCommas
      ? 'csv'
      : 'multiline_text';

  const existingKeys = new Set(
    existingCourses.map((c) => normalizeCourseKey(c.academicYear, c.semester, c.courseName))
  );

  let currentYear: number | null = null;
  let currentSemester: SemesterTerm | null = null;
  const rows: BulkImportedCourseRow[] = [];
  const skippedLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Skip obvious table header lines
    if (/^(?:연도|학년도|학기).*과목명/.test(line) || /^year\s*[,\t]/i.test(line)) {
      continue;
    }

    // Check if line is a standalone semester header (e.g. "2026년 1학기" or "[2025-2학기]")
    const headerSem = parseSemesterFromText(line);
    if (
      headerSem.year !== null &&
      headerSem.semester !== null &&
      !/\d+(?:\.\d+)?\s*학점/.test(line) &&
      !line.includes('\t') &&
      line.split(',').length < 3
    ) {
      currentYear = headerSem.year;
      currentSemester = headerSem.semester;
      continue;
    }

    let academicYear: number | null = headerSem.year ?? currentYear;
    let semester: SemesterTerm | null = headerSem.semester ?? currentSemester;
    let courseName = '';
    let credits: number | null = null;
    let grade: LetterGrade | null = null;
    let courseCategory: CourseCategory = parseCategoryFromText(line);
    const gradeStatus: GradeStatus = parseStatusFromText(line);

    if (formatDetected === 'tsv' || formatDetected === 'csv') {
      const cols = line.split(formatDetected === 'tsv' ? '\t' : ',').map((c) => c.trim().replace(/^"|"$/g, ''));
      for (const col of cols) {
        const semCol = parseSemesterFromText(col);
        if (semCol.year && !academicYear) academicYear = semCol.year;
        if (semCol.semester && !semester) semester = semCol.semester;

        const g = normalizeGrade(col);
        if (g && !grade) {
          grade = g;
          continue;
        }
        const crMatch = col.match(/^(\d+(?:\.\d+)?)\s*(?:학점)?$/);
        if (crMatch && credits === null) {
          const val = Number(crMatch[1]);
          if (val >= 0.5 && val <= 12) {
            credits = val;
            continue;
          }
        }
        const cat = parseCategoryFromText(col);
        if (cat !== '미분류') {
          courseCategory = cat;
          continue;
        }
        if (
          !courseName &&
          col.length >= 2 &&
          !/^20\d{2}/.test(col) &&
          !/^[12]학기$|^여름계절학기$|^겨울계절학기$/.test(col) &&
          !/^(?:confirmed|expected|enrolled|waived|확정|예상|수강\s*중|학점포기)$/i.test(col)
        ) {
          courseName = col;
        }
      }
    } else {
      // Plain text line: e.g. "전자회로 3학점 A+ 전공필수" or "2026년 1학기 전자회로 3학점 A+"
      const crMatch = line.match(/(\d+(?:\.\d+)?)\s*학점/);
      if (crMatch) {
        const val = Number(crMatch[1]);
        if (val >= 0.5 && val <= 12) credits = val;
        const before = line
          .slice(0, crMatch.index ?? 0)
          .replace(/20\d{2}\s*년?/g, '')
          .replace(/(?:여름|겨울)?\s*계절학기|[12]\s*학기/g, '')
          .replace(/(?:전공\s*필수|전공\s*선택|교양\s*필수|교양\s*선택|전필|전선|교필|교선|기타)/g, '')
          .replace(/^[-•·\s]+|[-•·\s]+$/g, '')
          .trim();
        courseName = before;

        const after = line.slice((crMatch.index ?? 0) + crMatch[0].length).trim();
        const gMatch = after.match(/^([A-Za-z][+-]?0?)/);
        if (gMatch) grade = normalizeGrade(gMatch[1]);
      } else {
        skippedLines.push(line);
        continue;
      }
    }

    if (!courseName && credits === null && grade === null) {
      skippedLines.push(line);
      continue;
    }

    const issues: string[] = [];
    if (!academicYear || !semester) issues.push('연도/학기 누락');
    if (!courseName) issues.push('과목명 누락');
    if (credits === null) issues.push('학점 누락/오류');
    if (grade === null) issues.push('성적 등급 누락/오류');

    const isDuplicate =
      academicYear !== null &&
      semester !== null &&
      courseName.length > 0 &&
      existingKeys.has(normalizeCourseKey(academicYear, semester, courseName));

    let potentialRetakeOfId: string | undefined;
    let potentialRetakeLabel: string | undefined;
    if (!isDuplicate && academicYear !== null && semester !== null && courseName) {
      const retakeMatches = findPotentialRetakeCandidates(
        courseName,
        academicYear,
        semester,
        existingCourses
      );
      if (retakeMatches.length > 0) {
        const prev = retakeMatches[0];
        potentialRetakeOfId = prev.id;
        potentialRetakeLabel = `${prev.academicYear} ${prev.semester} ${prev.courseName}(${prev.grade})`;
      }
    }

    rows.push({
      rowId: `bulk-${i}-${Math.random().toString(36).slice(2, 6)}`,
      selected: issues.length === 0 && !isDuplicate,
      academicYear,
      semester,
      courseName,
      credits,
      grade,
      courseCategory,
      gradeStatus,
      isDuplicate,
      potentialRetakeOfId,
      potentialRetakeLabel,
      linkAsRetake: false, // Never auto-confirmed! User must opt-in explicitly.
      issues,
    });
  }

  return { formatDetected, rows, skippedLines };
}
