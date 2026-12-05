import type { LetterGrade } from '../services/gpaCalculator';
import type { CampusOption } from './life';

export type SemesterTerm = '1학기' | '2학기' | '여름계절학기' | '겨울계절학기';

export type CourseCategory =
  | '전공필수'
  | '전공선택'
  | '교양필수'
  | '교양선택'
  | '기타'
  | '미분류';

export type GradeStatus = 'confirmed' | 'expected' | 'enrolled' | 'waived';

export const SEMESTER_TERMS: SemesterTerm[] = ['1학기', '2학기', '여름계절학기', '겨울계절학기'];
export const COURSE_CATEGORIES: CourseCategory[] = [
  '전공필수',
  '전공선택',
  '교양필수',
  '교양선택',
  '기타',
  '미분류',
];

export const GRADE_STATUS_LABELS: Record<GradeStatus, string> = {
  confirmed: '확정 성적',
  expected: '예상 성적',
  enrolled: '수강 중',
  waived: '학점포기(W)',
};

export interface PersonalCourseRecord {
  id: string;
  academicYear: number;
  semester: SemesterTerm;
  courseCode?: string;
  courseName: string;
  credits: number;
  grade: LetterGrade;
  courseCategory: CourseCategory;
  gradeStatus: GradeStatus;
  retakeOf?: string; // ID of earlier course superseded by this retake
  createdAt: number;
  updatedAt: number;
}

export type NoticeSubmissionState = 'submitted' | 'approved' | 'not_submitted' | 'unknown';
export type EnglishCourseStatus = 'not_taken' | 'passed' | 'failed_f';

export interface PersonalAcademicProfile {
  targetGpa: number | null;
  graduationTargetCredits: number | null; // Null until user explicitly sets it (never auto-saves fake 130)
  majorTargetCredits: number | null;
  geTargetCredits: number | null;
  activeAcademicYear?: number | null; // Explicit active term for timetable filtering
  activeSemester?: SemesterTerm | null;
  // Optional student context for Notice-to-Action (tri-state: null/undefined = 미입력, never fabricated!)
  campus?: 'jukjeon' | 'cheonan' | null;
  department?: string | null;
  admissionYear?: number | null;
  expectedGraduationTerm?: string | null; // e.g. '2027-02'
  isTransferOrChangeMajor?: boolean | null;
  isOnLeave?: boolean | null;
  isEarlyGraduation?: boolean | null;
  hasQualifyingEnglishScore?: boolean | null;
  englishCourseStatus?: EnglishCourseStatus | null;
  updatedAt: number;
}

export type DayOfWeekKo = '월' | '화' | '수' | '목' | '금' | '토';

export interface TimetableEntry {
  id: string;
  academicYear: number;
  semester: SemesterTerm;
  courseName: string;
  dayOfWeek: DayOfWeekKo;
  startTime: string; // HH:MM (24h, explicit user input — no unverified period mapping)
  endTime: string; // HH:MM (24h)
  room?: string;
  campus?: CampusOption;
}

export type PersonalTaskKind = 'assignment' | 'exam' | 'personal';
export type PersonalTaskPriority = 'high' | 'medium' | 'low';

export interface PersonalTaskItem {
  id: string;
  title: string;
  kind: PersonalTaskKind;
  courseName?: string;
  dueDate: string; // YYYY-MM-DD
  dueTime?: string; // HH:MM
  priority: PersonalTaskPriority;
  completed: boolean;
  createdAt: number;
}

export interface PersonalChangeLogEntry {
  id: string;
  timestamp: number;
  action: 'add' | 'update' | 'delete' | 'restore' | 'clear';
  entityType: 'course' | 'profile' | 'timetable' | 'task' | 'all';
  summary: string;
}

export interface PersonalAcademicSnapshot {
  schemaVersion: '1.0.0';
  profile: PersonalAcademicProfile;
  courses: PersonalCourseRecord[];
  timetable: TimetableEntry[];
  tasks: PersonalTaskItem[];
  noticeStates?: Record<string, NoticeSubmissionState>;
  auditLog: PersonalChangeLogEntry[];
}

export interface PendingScheduleMutation {
  domain: 'timetable' | 'task';
  action: 'add' | 'update' | 'delete' | 'complete';
  timetableEntry?: Omit<TimetableEntry, 'id'>;
  timetablePatch?: Partial<Pick<TimetableEntry, 'dayOfWeek' | 'startTime' | 'endTime' | 'room'>>;
  taskItem?: Omit<PersonalTaskItem, 'id' | 'createdAt'>;
  taskPatch?: Partial<Pick<PersonalTaskItem, 'title' | 'dueDate' | 'priority' | 'completed'>>;
  targetId?: string;
  targetLabel?: string;
}

export interface PendingCourseMutation {
  mutationId: string;
  action: 'add' | 'update' | 'delete' | 'complete';
  summary: string;
  courses: Array<Omit<PersonalCourseRecord, 'id' | 'createdAt' | 'updatedAt'>>;
  targetCourseId?: string;
  updatePatch?: Partial<Pick<PersonalCourseRecord, 'grade' | 'credits' | 'courseCategory' | 'gradeStatus'>>;
  scheduleMutation?: PendingScheduleMutation;
  duplicates: Array<{ courseName: string; academicYear: number; semester: SemesterTerm }>;
  warnings: string[];
  createdAt: number;
}
