import { z } from 'zod';
import type { PersonalAcademicSnapshot, PersonalCourseRecord } from '../../types/personal';
import { normalizeCourseKey, sanitizeRetakeReferences } from './personalDb';

const LetterGradeSchema = z.enum(['A+', 'A', 'B+', 'B', 'C+', 'C', 'D+', 'D', 'F', 'P', 'NP']);
const SemesterTermSchema = z.enum(['1학기', '2학기', '여름계절학기', '겨울계절학기']);
const CourseCategorySchema = z.enum([
  '전공필수',
  '전공선택',
  '교양필수',
  '교양선택',
  '기타',
  '미분류',
]);
const GradeStatusSchema = z.enum(['confirmed', 'expected', 'enrolled', 'waived']);

const CourseRecordSchema = z.object({
  id: z.string().min(1),
  academicYear: z.number().int().min(2000).max(2040),
  semester: SemesterTermSchema,
  courseCode: z.string().optional(),
  courseName: z.string().min(1).max(100),
  credits: z.number().min(0.5).max(12),
  grade: LetterGradeSchema,
  courseCategory: CourseCategorySchema,
  gradeStatus: GradeStatusSchema,
  retakeOf: z.string().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

const ProfileSchema = z.object({
  targetGpa: z.number().min(0).max(4.5).nullable(),
  graduationTargetCredits: z.number().min(24).max(240).nullable(),
  majorTargetCredits: z.number().min(0).max(160).nullable(),
  geTargetCredits: z.number().min(0).max(100).nullable(),
  activeAcademicYear: z.number().int().min(2000).max(2040).nullable().optional(),
  activeSemester: SemesterTermSchema.nullable().optional(),
  campus: z.enum(['jukjeon', 'cheonan']).nullable().optional(),
  department: z.string().nullable().optional(),
  admissionYear: z.number().int().min(2000).max(2040).nullable().optional(),
  expectedGraduationTerm: z.string().nullable().optional(),
  isTransferOrChangeMajor: z.boolean().nullable().optional(),
  isOnLeave: z.boolean().nullable().optional(),
  isEarlyGraduation: z.boolean().nullable().optional(),
  hasQualifyingEnglishScore: z.boolean().nullable().optional(),
  englishCourseStatus: z.enum(['not_taken', 'passed', 'failed_f']).nullable().optional(),
  updatedAt: z.number(),
});

const TimetableSchema = z.object({
  id: z.string().min(1),
  academicYear: z.number().int().min(2000).max(2040),
  semester: SemesterTermSchema,
  courseName: z.string().min(1),
  dayOfWeek: z.enum(['월', '화', '수', '목', '금', '토']),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  room: z.string().optional(),
  campus: z.enum(['jukjeon', 'cheonan', 'both']).optional(),
});

const TaskSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  kind: z.enum(['assignment', 'exam', 'personal']),
  courseName: z.string().optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueTime: z.string().optional(),
  priority: z.enum(['high', 'medium', 'low']),
  completed: z.boolean(),
  createdAt: z.number(),
});

export const PersonalBackupSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  exportedAt: z.string().optional(),
  profile: ProfileSchema,
  courses: z.array(CourseRecordSchema),
  timetable: z.array(TimetableSchema).default([]),
  tasks: z.array(TaskSchema).default([]),
  noticeStates: z
    .record(z.string(), z.enum(['submitted', 'approved', 'not_submitted', 'unknown']))
    .optional(),
  auditLog: z.array(z.any()).default([]),
});

export interface BackupRestorePreview {
  valid: boolean;
  error?: string;
  snapshot?: PersonalAcademicSnapshot;
  totalCoursesInBackup: number;
  newCoursesCount: number;
  duplicateCoursesCount: number;
  timetableCount: number;
  tasksCount: number;
  danglingRetakeLinksCount?: number;
}

export function serializePersonalBackup(snapshot: PersonalAcademicSnapshot): string {
  return JSON.stringify(
    {
      ...snapshot,
      exportedAt: new Date().toISOString(),
      privacyNote:
        '이 파일은 단잇(DAN:IT) 사용자의 로컬 브라우저에서 내보낸 개인 학사 데이터입니다. 타인과 공유하지 마세요.',
    },
    null,
    2
  );
}

/**
 * Validates backup JSON strictly via Zod and computes duplicate/new preview counts
 * BEFORE mutating the user's IndexedDB.
 */
export function previewPersonalBackupRestore(
  rawJson: string,
  existingCourses: PersonalCourseRecord[]
): BackupRestorePreview {
  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(rawJson);
  } catch {
    return {
      valid: false,
      error: '올바른 JSON 형식의 백업 파일이 아닙니다.',
      totalCoursesInBackup: 0,
      newCoursesCount: 0,
      duplicateCoursesCount: 0,
      timetableCount: 0,
      tasksCount: 0,
    };
  }

  const parsed = PersonalBackupSchema.safeParse(parsedRaw);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return {
      valid: false,
      error: `백업 스키마 검증 실패 (${firstIssue?.path.join('.') || 'root'}: ${firstIssue?.message ?? '손상된 데이터'})`,
      totalCoursesInBackup: 0,
      newCoursesCount: 0,
      duplicateCoursesCount: 0,
      timetableCount: 0,
      tasksCount: 0,
    };
  }

  const existingKeys = new Set(
    existingCourses.map((c) => normalizeCourseKey(c.academicYear, c.semester, c.courseName))
  );
  let dupCount = 0;
  for (const c of parsed.data.courses) {
    if (existingKeys.has(normalizeCourseKey(c.academicYear, c.semester, c.courseName))) {
      dupCount++;
    }
  }

  const { courses: sanitizedCourses, strippedCount } = sanitizeRetakeReferences(parsed.data.courses);

  return {
    valid: true,
    snapshot: {
      schemaVersion: '1.0.0',
      profile: {
        ...parsed.data.profile,
        activeAcademicYear: parsed.data.profile.activeAcademicYear ?? null,
        activeSemester: parsed.data.profile.activeSemester ?? null,
      },
      courses: sanitizedCourses,
      timetable: parsed.data.timetable,
      tasks: parsed.data.tasks,
      noticeStates: parsed.data.noticeStates ?? {},
      auditLog: [],
    },
    totalCoursesInBackup: sanitizedCourses.length,
    newCoursesCount: sanitizedCourses.length - dupCount,
    duplicateCoursesCount: dupCount,
    timetableCount: parsed.data.timetable.length,
    tasksCount: parsed.data.tasks.length,
    danglingRetakeLinksCount: strippedCount,
  };
}

export function exportCoursesToCsv(courses: PersonalCourseRecord[]): string {
  const esc = (v: string | number | undefined) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['연도', '학기', '과목명', '학점', '성적', '이수구분', '상태'];
  const rows = courses.map((c) => [
    esc(c.academicYear),
    esc(c.semester),
    esc(c.courseName),
    esc(c.credits),
    esc(c.grade),
    esc(c.courseCategory),
    esc(c.gradeStatus),
  ]);
  // UTF-8 BOM for clean Korean display in Excel
  return `\uFEFF${[header.join(','), ...rows.map((r) => r.join(','))].join('\r\n')}`;
}
