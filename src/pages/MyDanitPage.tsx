import {
  AlertTriangle,
  Calendar,
  CheckSquare,
  Clock,
  Download,
  GraduationCap,
  Plus,
  ShieldAlert,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { useState } from 'react';
import { BrandMark } from '../components/Brand/BrandMark';
import type { LetterGrade } from '../services/gpaCalculator';
import {
  buildPersonalTasksIcs,
  detectTimetableConflicts,
  getNextClassToday,
  type PersonalAcademicSummary,
} from '../services/personal/academicMetrics';
import {
  exportCoursesToCsv,
  previewPersonalBackupRestore,
  serializePersonalBackup,
  type BackupRestorePreview,
} from '../services/personal/backupService';
import {
  parseBulkGradeText,
  type BulkImportedCourseRow,
} from '../services/personal/bulkGradeImporter';
import {
  runAcademicHealthCheck,
  simulateAcademicStrategies,
  type HealthCheckStatus,
} from '../services/personal/decisionEngine';
import type { Article } from '../types/regulation';
import {
  COURSE_CATEGORIES,
  GRADE_STATUS_LABELS,
  SEMESTER_TERMS,
  type CourseCategory,
  type DayOfWeekKo,
  type EnglishCourseStatus,
  type GradeStatus,
  type PersonalAcademicProfile,
  type PersonalAcademicSnapshot,
  type PersonalCourseRecord,
  type PersonalTaskItem,
  type PersonalTaskKind,
  type PersonalTaskPriority,
  type SemesterTerm,
  type TimetableEntry,
} from '../types/personal';

interface MyDanitPageProps {
  snapshot: PersonalAcademicSnapshot;
  summary: PersonalAcademicSummary;
  storageError: string | null;
  onAddCourses: (
    inputs: Array<Omit<PersonalCourseRecord, 'id' | 'createdAt' | 'updatedAt'>>
  ) => Promise<unknown>;
  onDeleteCourse: (id: string) => Promise<unknown>;
  onUpdateProfile: (patch: Partial<Omit<PersonalAcademicProfile, 'updatedAt'>>) => Promise<void>;
  onAddTimetable: (entry: Omit<TimetableEntry, 'id'>) => Promise<unknown>;
  onDeleteTimetable: (id: string) => Promise<void>;
  onAddTask: (task: Omit<PersonalTaskItem, 'id' | 'createdAt'>) => Promise<unknown>;
  onToggleTask: (id: string) => Promise<void>;
  onDeleteTask: (id: string) => Promise<void>;
  onClearGrades: () => Promise<void>;
  onClearAll: () => Promise<void>;
  onRestoreBackup: (incoming: PersonalAcademicSnapshot, mode: 'merge' | 'replace') => Promise<void>;
  onGoToChatWithPrompt: (prompt: string) => void;
  articleMap?: Map<string, Article>;
  onOpenArticle?: (article: Article) => void;
  isDemoMode?: boolean;
  onSyncCampus?: (campus: 'jukjeon' | 'cheonan') => void;
}

type SubTab = 'grades' | 'decision' | 'timetable' | 'tasks' | 'backup';

const GRADES_LIST: LetterGrade[] = ['A+', 'A', 'B+', 'B', 'C+', 'C', 'D+', 'D', 'F', 'P', 'NP'];
const DAYS: DayOfWeekKo[] = ['월', '화', '수', '목', '금', '토'];

function downloadText(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function daysUntil(isoDate: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${isoDate}T00:00:00`);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function MyDanitPage({
  snapshot,
  summary,
  storageError,
  onAddCourses,
  onDeleteCourse,
  onUpdateProfile,
  onAddTimetable,
  onDeleteTimetable,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onClearGrades,
  onClearAll,
  onRestoreBackup,
  onGoToChatWithPrompt,
  articleMap,
  onOpenArticle,
  isDemoMode = false,
  onSyncCampus,
}: MyDanitPageProps) {
  const [tab, setTab] = useState<SubTab>('grades');
  const [strategyMaxCredits, setStrategyMaxCredits] = useState(19);
  const [strategyNewGrade, setStrategyNewGrade] = useState<Exclude<LetterGrade, 'P' | 'NP'>>('A');
  const [strategyGradDeferred, setStrategyGradDeferred] = useState(false);

  // Real user academic profile inputs (tri-state: '' = 미입력, 'yes' = 예, 'no' = 아니요)
  const boolToTri = (v: boolean | null | undefined): '' | 'yes' | 'no' =>
    v === true ? 'yes' : v === false ? 'no' : '';
  const triToBool = (v: string): boolean | null =>
    v === 'yes' ? true : v === 'no' ? false : null;

  const [profCampus, setProfCampus] = useState<'' | 'jukjeon' | 'cheonan'>(
    snapshot.profile.campus ?? ''
  );
  const [profDept, setProfDept] = useState(snapshot.profile.department ?? '');
  const [profAdmYear, setProfAdmYear] = useState(
    snapshot.profile.admissionYear ? String(snapshot.profile.admissionYear) : ''
  );
  const [profGradTerm, setProfGradTerm] = useState(snapshot.profile.expectedGraduationTerm ?? '');
  const [profTransfer, setProfTransfer] = useState<'' | 'yes' | 'no'>(
    boolToTri(snapshot.profile.isTransferOrChangeMajor)
  );
  const [profLeave, setProfLeave] = useState<'' | 'yes' | 'no'>(
    boolToTri(snapshot.profile.isOnLeave)
  );
  const [profEarlyGrad, setProfEarlyGrad] = useState<'' | 'yes' | 'no'>(
    boolToTri(snapshot.profile.isEarlyGraduation)
  );
  const [profEngScore, setProfEngScore] = useState<'' | 'yes' | 'no'>(
    boolToTri(snapshot.profile.hasQualifyingEnglishScore)
  );
  const [profEngCourse, setProfEngCourse] = useState<'' | EnglishCourseStatus>(
    snapshot.profile.englishCourseStatus ?? ''
  );

  // Add course form state
  const [year, setYear] = useState(2026);
  const [semester, setSemester] = useState<SemesterTerm>('1학기');
  const [courseName, setCourseName] = useState('');
  const [credits, setCredits] = useState(3);
  const [grade, setGrade] = useState<LetterGrade>('A+');
  const [category, setCategory] = useState<CourseCategory>('전공필수');
  const [gradeStatus, setGradeStatus] = useState<GradeStatus>('confirmed');

  // Profile goal inputs
  const [targetGpaInput, setTargetGpaInput] = useState(
    snapshot.profile.targetGpa !== null ? String(snapshot.profile.targetGpa) : ''
  );
  const [gradTargetInput, setGradTargetInput] = useState(
    snapshot.profile.graduationTargetCredits !== null
      ? String(snapshot.profile.graduationTargetCredits)
      : ''
  );

  // Timetable form state
  const [ttCourse, setTtCourse] = useState('');
  const [ttDay, setTtDay] = useState<DayOfWeekKo>('월');
  const [ttStart, setTtStart] = useState('09:00');
  const [ttEnd, setTtEnd] = useState('10:30');
  const [ttRoom, setTtRoom] = useState('');
  const [activeYearInput, setActiveYearInput] = useState(
    snapshot.profile.activeAcademicYear ? String(snapshot.profile.activeAcademicYear) : ''
  );
  const [activeSemesterInput, setActiveSemesterInput] = useState<SemesterTerm | ''>(
    snapshot.profile.activeSemester ?? ''
  );

  // Task form state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskKind, setTaskKind] = useState<PersonalTaskKind>('assignment');
  const [taskCourse, setTaskCourse] = useState('');
function getKstTodayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

  const [taskDate, setTaskDate] = useState(() => getKstTodayIso());
  const [taskPriority, setTaskPriority] = useState<PersonalTaskPriority>('medium');

  // Backup restore preview state
  const [restorePreview, setRestorePreview] = useState<BackupRestorePreview | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  // Bulk grade import state
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [bulkRawText, setBulkRawText] = useState('');
  const [bulkRows, setBulkRows] = useState<BulkImportedCourseRow[]>([]);
  const [bulkSkipped, setBulkSkipped] = useState<string[]>([]);
  const [bulkFormat, setBulkFormat] = useState<string | null>(null);
  const [isBulkSaving, setIsBulkSaving] = useState(false);

  const conflicts = detectTimetableConflicts(snapshot.timetable);
  const nextClass = getNextClassToday(snapshot.timetable, new Date(), snapshot.profile);

  const showToast = (msg: string) => {
    setStatusToast(msg);
    setTimeout(() => setStatusToast(null), 3000);
  };

  const handleAddCourseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseName.trim()) return;
    await onAddCourses([
      {
        academicYear: year,
        semester,
        courseName: courseName.trim(),
        credits: Number(credits),
        grade,
        courseCategory: category,
        gradeStatus,
      },
    ]);
    setCourseName('');
    showToast('과목이 로컬 데이터베이스에 저장되었어요.');
  };

  const handleSaveGoals = async () => {
    const parsedGpa = targetGpaInput.trim() ? Number(targetGpaInput) : null;
    const parsedGrad = gradTargetInput.trim() ? Number(gradTargetInput) : null;
    await onUpdateProfile({
      targetGpa: parsedGpa !== null && parsedGpa >= 0 && parsedGpa <= 4.5 ? parsedGpa : null,
      graduationTargetCredits:
        parsedGrad !== null && parsedGrad >= 24 && parsedGrad <= 240 ? parsedGrad : null,
    });
    showToast('개인 목표 설정이 저장되었어요.');
  };

  const handleBackupFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const preview = previewPersonalBackupRestore(text, snapshot.courses);
    setRestorePreview(preview);
    e.target.value = '';
  };

  const handleBulkParse = (textOverride?: string) => {
    const src = textOverride ?? bulkRawText;
    if (!src.trim()) return;
    const res = parseBulkGradeText(src, snapshot.courses);
    setBulkFormat(res.formatDetected);
    setBulkRows(res.rows);
    setBulkSkipped(res.skippedLines);
  };

  const handleBulkFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setBulkRawText(text);
    handleBulkParse(text);
    e.target.value = '';
  };

  const updateBulkRow = (rowId: string, patch: Partial<BulkImportedCourseRow>) => {
    setBulkRows((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const next = { ...row, ...patch };
        const issues: string[] = [];
        if (!next.academicYear || !next.semester) issues.push('연도/학기 누락');
        if (!next.courseName.trim()) issues.push('과목명 누락');
        if (next.credits === null || next.credits < 0.5 || next.credits > 12) issues.push('학점 누락/오류');
        if (!next.grade) issues.push('성적 등급 누락/오류');
        return { ...next, issues };
      })
    );
  };

  const handleCommitBulkImport = async () => {
    if (isBulkSaving) return;
    const validSelected = bulkRows.filter(
      (r) =>
        r.selected &&
        r.issues.length === 0 &&
        r.academicYear !== null &&
        r.semester !== null &&
        r.credits !== null &&
        r.grade !== null
    );
    if (validSelected.length === 0) return;
    setIsBulkSaving(true);
    try {
      await onAddCourses(
        validSelected.map((r) => ({
          academicYear: r.academicYear!,
          semester: r.semester!,
          courseName: r.courseName.trim(),
          credits: r.credits!,
          grade: r.grade!,
          courseCategory: r.courseCategory,
          gradeStatus: r.gradeStatus,
          ...(r.linkAsRetake && r.potentialRetakeOfId ? { retakeOf: r.potentialRetakeOfId } : {}),
        }))
      );
      setBulkRows([]);
      setBulkSkipped([]);
      setBulkRawText('');
      setBulkFormat(null);
      showToast(`${validSelected.length}개 과목이 로컬 데이터베이스에 일괄 저장되었어요.`);
    } finally {
      setIsBulkSaving(false);
    }
  };

  // Semester chart points (confirmed terms with valid GPA)
  const chartTerms = summary.semesterSummaries.filter((s) => s.semesterGpa !== null);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 px-4 py-6 sm:px-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex items-center gap-3.5">
          <BrandMark variant="study" size={56} className="shrink-0" />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-[20px] font-extrabold text-[var(--primary)]">MY 단잇</h1>
              <span className="rounded-full bg-[var(--accent-tint)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--primary)]">
                로컬 전용 IndexedDB
              </span>
            </div>
            <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
              성적·시간표·과제 일정을 브라우저 내부에만 안전하게 관리합니다 (외부 서버 전송 없음).
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            onGoToChatWithPrompt(
              '2026년 1학기 전자회로 3학점 A+, 제어공학 3학점 B+, 사회봉사 2학점 P 등록해 줘'
            )
          }
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[var(--primary-hover)]"
        >
          <Plus className="h-4 w-4" />
          대화로 성적 등록해보기
        </button>
      </div>

      {storageError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-[13px] text-rose-800">
          저장소 오류: {storageError}
        </div>
      )}

      {isDemoMode && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-[12.5px] text-amber-950">
          <strong>단잇 체험 모드 (가상 학생 데이터)</strong> — 이 데이터는 새로고침 시 초기화되며 실제 사용자 IndexedDB와 완전히 분리됩니다.
        </div>
      )}

      {statusToast && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-[13px] font-semibold text-emerald-900">
          {statusToast}
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-3">
        {(
          [
            ['grades', '성적 · 평점 대시보드'],
            ['decision', '학사 진단 · 전략 AI'],
            ['timetable', `내 시간표 (${snapshot.timetable.length})`],
            ['tasks', `과제 · 시험 일정 (${snapshot.tasks.filter((t) => !t.completed).length})`],
            ['backup', '백업 · 복원 · 개인정보'],
          ] as Array<[SubTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-[13px] font-semibold transition ${
              tab === id
                ? 'bg-[var(--primary)] text-white'
                : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--accent-tint)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ==================== TAB 1: GRADES & GPA DASHBOARD (P0) ==================== */}
      {tab === 'grades' && (
        <div className="space-y-5">
          {/* KPI Cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="text-[12px] text-[var(--text-secondary)]">확정 누적 평점</div>
              <div className="mt-1 text-[26px] font-extrabold text-[var(--primary)]">
                {summary.cumulativeGpa !== null ? summary.cumulativeGpa.toFixed(2) : '산정 불가'}
              </div>
              <div className="text-[11px] text-[#94a3b8]">평점 산정 {summary.gpaCredits}학점</div>
            </div>

            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="text-[12px] text-[var(--text-secondary)]">전공 평점</div>
              <div className="mt-1 text-[26px] font-extrabold text-[var(--accent)]">
                {summary.majorGpa !== null ? summary.majorGpa.toFixed(2) : '산정 불가'}
              </div>
              <div className="text-[11px] text-[#94a3b8]">전공 {summary.majorGpaCredits}학점</div>
            </div>

            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="text-[12px] text-[var(--text-secondary)]">총 취득학점</div>
              <div className="mt-1 text-[26px] font-extrabold text-[var(--text-primary)]">
                {summary.earnedCredits}
                <span className="text-[14px] font-semibold text-[var(--text-secondary)]">학점</span>
              </div>
              <div className="text-[11px] text-[#94a3b8]">
                P 과목 {summary.passCredits}학점 포함
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="text-[12px] text-[var(--text-secondary)]">졸업 목표 진행률</div>
              <div className="mt-1 text-[26px] font-extrabold text-emerald-700">
                {summary.graduationProgress.percent !== null
                  ? `${summary.graduationProgress.percent}%`
                  : '미설정'}
              </div>
              <div className="text-[11px] text-[#94a3b8]">
                {summary.graduationProgress.targetCredits !== null
                  ? `사용자 목표 ${summary.graduationProgress.targetCredits}학점 기준`
                  : '아래에서 목표 학점 설정'}
              </div>
            </div>
          </div>

          {/* Goal Settings Bar */}
          <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div>
              <label className="block text-[12px] font-semibold text-[var(--text-secondary)]">
                목표 평점 (4.5 만점)
              </label>
              <input
                type="number"
                step="0.05"
                min="0"
                max="4.5"
                value={targetGpaInput}
                onChange={(e) => setTargetGpaInput(e.target.value)}
                placeholder="예: 4.0"
                className="mt-1 w-32 rounded-lg border border-[var(--border)] px-3 py-1.5 text-[14px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[var(--text-secondary)]">
                졸업 목표학점 (본인 학과 기준)
              </label>
              <input
                type="number"
                min="24"
                max="240"
                value={gradTargetInput}
                onChange={(e) => setGradTargetInput(e.target.value)}
                placeholder="예: 130"
                className="mt-1 w-40 rounded-lg border border-[var(--border)] px-3 py-1.5 text-[14px]"
              />
            </div>
            <button
              type="button"
              onClick={handleSaveGoals}
              className="min-h-[38px] rounded-xl bg-[var(--primary)] px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-[var(--primary-hover)]"
            >
              목표 저장
            </button>
            {summary.targetGpaAnalysis && (
              <p className="text-[13px] font-medium text-[var(--primary)]">
                → {summary.targetGpaAnalysis.message}
              </p>
            )}
          </div>

          {/* Empty State with Bear Mascot (NEVER shows fake grades as real data) */}
          {snapshot.courses.length === 0 ? (
            <div className="flex flex-col items-center rounded-2xl border border-dashed border-[#cbd5e1] bg-[var(--surface)] px-6 py-10 text-center">
              <BrandMark variant="study" size={80} className="mb-3" />
              <h2 className="text-[17px] font-bold text-[var(--primary)]">
                아직 등록된 개인 성적이 없어요
              </h2>
              <p className="mt-1.5 max-w-md text-[14px] text-[var(--text-secondary)]">
                단잇 챗봇에 자연어로 성적을 말씀하시거나 아래 입력 폼으로 과목을 등록해 보세요.
                예시 성적을 실제 기록으로 임의 저장하지 않습니다.
              </p>
              <button
                type="button"
                onClick={() =>
                  onGoToChatWithPrompt(
                    '2026년 1학기 전자회로 3학점 A+, 제어공학 3학점 B+, 사회봉사 2학점 P 등록해 줘'
                  )
                }
                className="mt-4 rounded-xl bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[var(--primary)]"
              >
                챗봇으로 성적 등록 시작하기
              </button>
            </div>
          ) : (
            <>
              {/* Lightweight SVG Semester & Cumulative GPA Trend Chart */}
              {chartTerms.length > 0 && (
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <h2 className="text-[14px] font-bold text-[var(--primary)]">
                      학기별 · 누적 평점 추이 (확정 성적 기준)
                    </h2>
                    <div className="flex items-center gap-3 text-[11px] text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1">
                        <span className="h-2 w-2 rounded-full bg-[#2F6EF7]" /> 학기 평점
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-2 w-2 rounded-full bg-[#0B2D6B]" /> 누적 평점
                      </span>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <svg viewBox="0 0 560 150" className="h-36 w-full min-w-[360px]">
                      {[1.5, 3.0, 4.5].map((g) => {
                        const y = 125 - (g / 4.5) * 105;
                        return (
                          <g key={g}>
                            <line x1="36" y1={y} x2="540" y2={y} stroke="#E2E8F0" strokeDasharray="3 3" />
                            <text x="6" y={y + 4} fill="#94A3B8" fontSize="10">
                              {g.toFixed(1)}
                            </text>
                          </g>
                        );
                      })}
                      {chartTerms.map((t, i) => {
                        const x =
                          chartTerms.length === 1
                            ? 280
                            : 60 + (i * 450) / Math.max(1, chartTerms.length - 1);
                        const ySem = 125 - ((t.semesterGpa ?? 0) / 4.5) * 105;
                        const yCum = 125 - ((t.cumulativeGpaAtTerm ?? 0) / 4.5) * 105;
                        return (
                          <g key={t.key}>
                            <circle cx={x} cy={ySem} r="5" fill="#2F6EF7" />
                            <circle cx={x} cy={yCum} r="4" fill="#0B2D6B" />
                            <text x={x} y={ySem - 9} textAnchor="middle" fill="#2F6EF7" fontSize="10" fontWeight="700">
                              {t.semesterGpa?.toFixed(2)}
                            </text>
                            <text x={x} y="144" textAnchor="middle" fill="#64748B" fontSize="10">
                              {t.academicYear}-{t.semester.replace('계절학기', '')}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </div>
              )}

              {/* Category Credits & Retake Candidates */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                  <h3 className="text-[14px] font-bold text-[var(--primary)]">이수구분별 취득학점</h3>
                  <div className="mt-2.5 grid grid-cols-2 gap-2 text-[13px]">
                    {COURSE_CATEGORIES.map((cat) => (
                      <div
                        key={cat}
                        className="flex items-center justify-between rounded-lg bg-[var(--surface-elevated)] px-3 py-2"
                      >
                        <span className="text-[var(--text-secondary)]">{cat}</span>
                        <span className="font-bold text-[var(--text-primary)]">
                          {summary.categoryCredits[cat]}학점
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                  <h3 className="text-[14px] font-bold text-[var(--primary)]">
                    재수강 후보 (C+ 이하 · 시행세칙 제7조)
                  </h3>
                  {summary.retakeCandidates.length === 0 ? (
                    <p className="mt-2 text-[13px] text-[var(--text-secondary)]">
                      현재 C+ 이하 재수강 후보 과목이 없어요.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-1.5 text-[13px]">
                      {summary.retakeCandidates.map((c) => (
                        <li
                          key={c.id}
                          className="flex items-center justify-between rounded-lg bg-amber-50/70 px-3 py-2"
                        >
                          <span className="font-medium text-amber-950">
                            {c.courseName} ({c.academicYear} {c.semester})
                          </span>
                          <span className="font-bold text-amber-800">
                            {c.grade} · {c.credits}학점
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* Semester-by-Semester Course List */}
              <div className="space-y-3">
                {summary.semesterSummaries.map((term) => (
                  <div
                    key={term.key}
                    className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-[15px] font-bold text-[var(--primary)]">
                        {term.academicYear}년 {term.semester}
                      </h3>
                      <span className="text-[13px] font-semibold text-[var(--accent)]">
                        학기 평점 {term.semesterGpa !== null ? term.semesterGpa.toFixed(2) : '산정 불가'} · 취득{' '}
                        {term.earnedCredits}학점
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {term.courses.map((c) => (
                        <div
                          key={c.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2 text-[13.5px]"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {c.courseName}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                              {c.courseCategory}
                            </span>
                            <span className="rounded bg-[var(--accent-tint)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--primary)]">
                              {GRADE_STATUS_LABELS[c.gradeStatus]}
                            </span>
                            {summary.supersededCourseIds.includes(c.id) && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-800">
                                재수강 대체됨
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-bold text-[var(--primary)]">
                              {c.credits}학점 · {c.grade}
                            </span>
                            <button
                              type="button"
                              onClick={() => void onDeleteCourse(c.id)}
                              aria-label={`${c.courseName} 삭제`}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* Direct Add Course Form */}
          <form
            onSubmit={handleAddCourseSubmit}
            className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3"
          >
            <h3 className="text-[14px] font-bold text-[var(--primary)]">직접 과목 추가</h3>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6">
              <input
                type="number"
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                min={2010}
                max={2035}
                className="rounded-lg border border-[var(--border)] px-2.5 py-2 text-[13px]"
                aria-label="연도"
              />
              <select
                value={semester}
                onChange={(e) => setSemester(e.target.value as SemesterTerm)}
                className="rounded-lg border border-[var(--border)] px-2.5 py-2 text-[13px]"
              >
                {SEMESTER_TERMS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={courseName}
                onChange={(e) => setCourseName(e.target.value)}
                placeholder="과목명 (예: 자료구조)"
                className="col-span-2 rounded-lg border border-[var(--border)] px-3 py-2 text-[13px]"
                required
              />
              <input
                type="number"
                step="0.5"
                min="0.5"
                max="12"
                value={credits}
                onChange={(e) => setCredits(Number(e.target.value))}
                className="rounded-lg border border-[var(--border)] px-2.5 py-2 text-[13px]"
                aria-label="학점"
              />
              <select
                value={grade}
                onChange={(e) => setGrade(e.target.value as LetterGrade)}
                className="rounded-lg border border-[var(--border)] px-2.5 py-2 text-[13px]"
              >
                {GRADES_LIST.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as CourseCategory)}
                  className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-[13px]"
                >
                  {COURSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={gradeStatus}
                  onChange={(e) => setGradeStatus(e.target.value as GradeStatus)}
                  className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-[13px]"
                >
                  {(['confirmed', 'expected', 'enrolled', 'waived'] as GradeStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {GRADE_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="min-h-[38px] rounded-xl bg-[var(--primary)] px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-[var(--primary-hover)]"
              >
                과목 저장
              </button>
            </div>
          </form>

          {/* Bulk Grade Import (Plain Text / TSV / CSV / Semester Blocks) with Editable Preview */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-bold text-[var(--primary)]">
                  성적표 일괄 가져오기 (텍스트 · CSV · TSV)
                </h3>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  여러 학기 성적을 한 번에 붙여넣거나 CSV/TXT 파일을 올려 미리보기에서 수정 후 저장할 수 있습니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkImport((v) => !v)}
                className="min-h-[36px] rounded-xl border border-[var(--border)] bg-white px-3 py-1.5 text-[12.5px] font-semibold text-[var(--primary)] hover:bg-[var(--accent-tint)]"
              >
                {showBulkImport ? '접기' : '일괄 가져오기 열기'}
              </button>
            </div>

            {showBulkImport && (
              <div className="space-y-3 border-t border-slate-100 pt-3">
                <textarea
                  rows={5}
                  value={bulkRawText}
                  onChange={(e) => setBulkRawText(e.target.value)}
                  placeholder={`예시 (학기별 블록 또는 TSV/CSV):\n2026년 1학기\n전자회로 3학점 A+ 전공필수\n운영체제 3학점 B+ 전공선택\n사회봉사 2학점 P 교양선택`}
                  className="w-full rounded-xl border border-[var(--border)] bg-white p-3 text-[13px] leading-relaxed focus:border-[var(--accent)] focus:outline-none"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleBulkParse()}
                    className="min-h-[38px] rounded-xl bg-[var(--primary)] px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-[var(--primary-hover)]"
                  >
                    미리보기 분석
                  </button>
                  <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--border)] bg-white px-3.5 py-1.5 text-[13px] font-semibold text-[var(--text-primary)] hover:bg-slate-50">
                    <Upload className="h-3.5 w-3.5" />
                    CSV/TXT 파일 선택
                    <input
                      type="file"
                      accept=".csv,.tsv,.txt,text/csv,text/plain"
                      onChange={handleBulkFilePick}
                      className="hidden"
                    />
                  </label>
                  {bulkFormat && (
                    <span className="text-[12px] text-[var(--text-secondary)]">
                      감지 형식: <strong>{bulkFormat.toUpperCase()}</strong> · 분석 {bulkRows.length}건
                      {bulkSkipped.length > 0 ? ` · 미인식 ${bulkSkipped.length}줄` : ''}
                    </span>
                  )}
                </div>

                {bulkRows.length > 0 && (
                  <div className="space-y-3">
                    <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-white">
                      <table className="w-full border-collapse text-left text-[12px]">
                        <thead>
                          <tr className="border-b border-slate-100 bg-slate-50 text-slate-600">
                            <th className="px-2 py-2">선택</th>
                            <th className="px-2 py-2">연도</th>
                            <th className="px-2 py-2">학기</th>
                            <th className="px-2 py-2">과목명</th>
                            <th className="px-2 py-2">학점</th>
                            <th className="px-2 py-2">성적</th>
                            <th className="px-2 py-2">이수구분</th>
                            <th className="px-2 py-2">상태 / 재수강 연결</th>
                          </tr>
                        </thead>
                        <tbody>
                          {bulkRows.map((row) => (
                            <tr
                              key={row.rowId}
                              className={`border-b border-slate-50 ${
                                row.issues.length > 0
                                  ? 'bg-rose-50/40'
                                  : row.isDuplicate
                                    ? 'bg-slate-50/70'
                                    : ''
                              }`}
                            >
                              <td className="px-2 py-1.5">
                                <input
                                  type="checkbox"
                                  checked={row.selected}
                                  disabled={row.issues.length > 0}
                                  onChange={(e) => updateBulkRow(row.rowId, { selected: e.target.checked })}
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="number"
                                  value={row.academicYear ?? ''}
                                  onChange={(e) =>
                                    updateBulkRow(row.rowId, {
                                      academicYear: e.target.value ? Number(e.target.value) : null,
                                    })
                                  }
                                  placeholder="2026"
                                  className="w-16 rounded border border-slate-200 px-1.5 py-1"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <select
                                  value={row.semester ?? ''}
                                  onChange={(e) =>
                                    updateBulkRow(row.rowId, {
                                      semester: (e.target.value || null) as SemesterTerm | null,
                                    })
                                  }
                                  className="rounded border border-slate-200 px-1 py-1"
                                >
                                  <option value="">선택</option>
                                  {SEMESTER_TERMS.map((s) => (
                                    <option key={s} value={s}>
                                      {s}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="text"
                                  value={row.courseName}
                                  onChange={(e) => updateBulkRow(row.rowId, { courseName: e.target.value })}
                                  className="w-28 rounded border border-slate-200 px-1.5 py-1"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="number"
                                  step="0.5"
                                  value={row.credits ?? ''}
                                  onChange={(e) =>
                                    updateBulkRow(row.rowId, {
                                      credits: e.target.value ? Number(e.target.value) : null,
                                    })
                                  }
                                  className="w-14 rounded border border-slate-200 px-1.5 py-1"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <select
                                  value={row.grade ?? ''}
                                  onChange={(e) =>
                                    updateBulkRow(row.rowId, {
                                      grade: (e.target.value || null) as LetterGrade | null,
                                    })
                                  }
                                  className="rounded border border-slate-200 px-1 py-1"
                                >
                                  <option value="">선택</option>
                                  {GRADES_LIST.map((g) => (
                                    <option key={g} value={g}>
                                      {g}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-2 py-1.5">
                                <select
                                  value={row.courseCategory}
                                  onChange={(e) =>
                                    updateBulkRow(row.rowId, {
                                      courseCategory: e.target.value as CourseCategory,
                                    })
                                  }
                                  className="rounded border border-slate-200 px-1 py-1"
                                >
                                  {COURSE_CATEGORIES.map((c) => (
                                    <option key={c} value={c}>
                                      {c}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-2 py-1.5 space-y-1">
                                {row.issues.length > 0 && (
                                  <span className="inline-block rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700">
                                    {row.issues.join(', ')}
                                  </span>
                                )}
                                {row.isDuplicate && (
                                  <span className="inline-block rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                                    중복 과목
                                  </span>
                                )}
                                {row.potentialRetakeLabel && (
                                  <label className="flex items-center gap-1 text-[11px] text-amber-900">
                                    <input
                                      type="checkbox"
                                      checked={row.linkAsRetake}
                                      onChange={(e) =>
                                        updateBulkRow(row.rowId, { linkAsRetake: e.target.checked })
                                      }
                                    />
                                    재수강 연결 ({row.potentialRetakeLabel})
                                  </label>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12px] text-[var(--text-secondary)]">
                        ※ 재수강 연결은 사용자가 직접 체크한 항목만 적용됩니다.
                      </span>
                      <button
                        type="button"
                        disabled={
                          isBulkSaving ||
                          bulkRows.filter((r) => r.selected && r.issues.length === 0).length === 0
                        }
                        onClick={() => void handleCommitBulkImport()}
                        className="min-h-[38px] rounded-xl bg-[var(--primary)] px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        선택한 {bulkRows.filter((r) => r.selected && r.issues.length === 0).length}개 과목 일괄 저장
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 1.5: DAN:IT DECISION ENGINE (HEALTH CHECK & STRATEGY) ==================== */}
      {tab === 'decision' && (() => {
        const healthReport = runAcademicHealthCheck({
          courses: snapshot.courses,
          profile: snapshot.profile,
          tasks: snapshot.tasks,
        });
        const strategyReport = simulateAcademicStrategies({
          courses: snapshot.courses,
          profile: snapshot.profile,
          maxSemesterCredits: strategyMaxCredits,
          assumedNewGrade: strategyNewGrade,
          isGraduationDeferred: strategyGradDeferred,
        });
        const badgeStyle: Record<HealthCheckStatus, string> = {
          충족: 'bg-emerald-100 text-emerald-800',
          미충족: 'bg-rose-100 text-rose-800',
          '확인 필요': 'bg-amber-100 text-amber-900',
          '해당 없음': 'bg-slate-100 text-slate-600',
        };
        return (
          <div className="space-y-6">
            {/* 0. Real User Academic Profile Form (for Notice-to-Action personalized matching) */}
            <div className="rounded-2xl border border-[#bfdbfe] bg-[var(--surface)] p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[15.5px] font-extrabold text-[var(--primary)]">
                    내 학적 프로필 설정 (맞춤 공지 판정용 · 미입력 항목은 임의 가정 안 함)
                  </h2>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    성적을 입력하지 않고 아래 프로필만 저장해도 첫 화면에 내게 해당하는 공식 공지 카드가 표시됩니다.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const parsedYear = profAdmYear.trim() ? Number(profAdmYear) : null;
                    const nextCampus = profCampus || null;
                    await onUpdateProfile({
                      campus: nextCampus,
                      department: profDept.trim() || null,
                      admissionYear:
                        parsedYear !== null && parsedYear >= 2000 && parsedYear <= 2035
                          ? parsedYear
                          : null,
                      expectedGraduationTerm: profGradTerm.trim() || null,
                      isTransferOrChangeMajor: triToBool(profTransfer),
                      isOnLeave: triToBool(profLeave),
                      isEarlyGraduation: triToBool(profEarlyGrad),
                      hasQualifyingEnglishScore: triToBool(profEngScore),
                      englishCourseStatus: profEngCourse || null,
                    });
                    if (nextCampus && onSyncCampus) {
                      onSyncCampus(nextCampus);
                    }
                    showToast('학적 프로필이 저장되었어요. 첫 화면에서 맞춤 공지를 확인해 보세요.');
                  }}
                  className="min-h-[36px] rounded-xl bg-[var(--primary)] px-4 py-1.5 text-[12.5px] font-bold text-white hover:bg-[var(--primary-hover)]"
                >
                  학적 프로필 저장
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 text-[12.5px]">
                <label className="space-y-1">
                  <span className="font-semibold text-[var(--text-secondary)]">캠퍼스</span>
                  <select
                    value={profCampus}
                    onChange={(e) => setProfCampus(e.target.value as '' | 'jukjeon' | 'cheonan')}
                    className="w-full rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5"
                  >
                    <option value="">미입력</option>
                    <option value="jukjeon">죽전캠퍼스</option>
                    <option value="cheonan">천안캠퍼스</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[var(--text-secondary)]">소속 학과</span>
                  <input
                    type="text"
                    list="danit-dept-list"
                    value={profDept}
                    onChange={(e) => setProfDept(e.target.value)}
                    placeholder="예: 전자전기공학과"
                    className="w-full rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5"
                  />
                  <datalist id="danit-dept-list">
                    <option value="전자전기공학과" />
                    <option value="융합반도체공학과" />
                    <option value="소프트웨어학과" />
                    <option value="컴퓨터공학과" />
                  </datalist>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[var(--text-secondary)]">입학연도 (학번)</span>
                  <input
                    type="number"
                    min={2010}
                    max={2030}
                    value={profAdmYear}
                    onChange={(e) => setProfAdmYear(e.target.value)}
                    placeholder="예: 2022"
                    className="w-full rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[var(--text-secondary)]">졸업예정 시기</span>
                  <select
                    value={profGradTerm}
                    onChange={(e) => setProfGradTerm(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5"
                  >
                    <option value="">미입력</option>
                    <option value="2027-02">2027년 2월 졸업예정</option>
                    <option value="2027-08">2027년 8월 졸업예정</option>
                    <option value="2028-02">2028년 2월 졸업예정</option>
                    <option value="other">기타 / 해당 없음</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[var(--text-secondary)]">편입 · 전과 여부</span>
                  <select
                    value={profTransfer}
                    onChange={(e) => setProfTransfer(e.target.value as '' | 'yes' | 'no')}
                    className="w-full rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5"
                  >
                    <option value="">미입력</option>
                    <option value="no">아니요</option>
                    <option value="yes">예 (편입·전과생)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[var(--text-secondary)]">휴학 여부</span>
                  <select
                    value={profLeave}
                    onChange={(e) => setProfLeave(e.target.value as '' | 'yes' | 'no')}
                    className="w-full rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5"
                  >
                    <option value="">미입력</option>
                    <option value="no">아니요 (재학 중)</option>
                    <option value="yes">예 (휴학 중)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[var(--text-secondary)]">조기졸업 여부</span>
                  <select
                    value={profEarlyGrad}
                    onChange={(e) => setProfEarlyGrad(e.target.value as '' | 'yes' | 'no')}
                    className="w-full rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5"
                  >
                    <option value="">미입력</option>
                    <option value="no">아니요</option>
                    <option value="yes">예 (조기졸업자)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[var(--text-secondary)]">공인영어 기준 충족(2년 내)</span>
                  <select
                    value={profEngScore}
                    onChange={(e) => setProfEngScore(e.target.value as '' | 'yes' | 'no')}
                    className="w-full rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5"
                  >
                    <option value="">미입력</option>
                    <option value="no">아니요 / 미보유</option>
                    <option value="yes">예 (TOEIC 850+ 등 충족)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-[var(--text-secondary)]">영어교과 기존 이수 여부</span>
                  <select
                    value={profEngCourse}
                    onChange={(e) => setProfEngCourse(e.target.value as '' | EnglishCourseStatus)}
                    className="w-full rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5"
                  >
                    <option value="">미입력</option>
                    <option value="not_taken">미이수</option>
                    <option value="passed">기이수 (성적 취득 완료)</option>
                    <option value="failed_f">F 학점 (기존 F 유지)</option>
                  </select>
                </label>
              </div>
            </div>

            {/* 1. 나의 학사 건강진단 */}
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[16px] font-extrabold text-[var(--primary)]">
                    나의 학사 건강진단 (7개 공식 학칙 연동 항목)
                  </h2>
                  <p className="text-[12.5px] text-[var(--text-secondary)]">
                    MY 단잇 개인 데이터와 단국대 공식 학칙을 결합해 상태를 점검합니다. 근거가 부족하면 임의로 확정하지 않습니다.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11.5px] font-bold">
                  {(['충족', '미충족', '확인 필요', '해당 없음'] as HealthCheckStatus[]).map((st) => (
                    <span key={st} className={`rounded-full px-2.5 py-0.5 ${badgeStyle[st]}`}>
                      {st} {healthReport.counts[st]}
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {healthReport.items.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-100 bg-white p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-bold text-[var(--primary)]">
                        {item.title}
                      </span>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${badgeStyle[item.status]}`}>
                        {item.status}
                      </span>
                    </div>
                    <p className="text-[13px] font-semibold text-[var(--text-primary)]">{item.summary}</p>
                    <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">{item.detail}</p>
                    {item.regulationIds.length > 0 && articleMap && onOpenArticle && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {item.regulationIds.map((rid) => {
                          const art = articleMap.get(rid);
                          if (!art) return null;
                          return (
                            <button
                              key={rid}
                              type="button"
                              onClick={() => onOpenArticle(art)}
                              className="rounded-md border border-[#dbeafe] bg-[var(--accent-tint)] px-2 py-0.5 text-[11px] font-semibold text-[var(--primary)] hover:bg-blue-100"
                            >
                              {art.regulation_name} {art.article_number} 보기
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-[11.5px] text-[#64748b]">※ {healthReport.caveat}</p>
            </div>

            {/* 2. AI 학업 전략 시뮬레이터 */}
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-[16px] font-extrabold text-[var(--primary)]">
                    AI 학업 전략 시뮬레이터 (0/1 Knapsack DP · 원시 평점합계)
                  </h2>
                  <p className="text-[12.5px] text-[var(--text-secondary)]">
                    신규 수강과 재수강을 합친 전체 학기 수강학점 제약 하에서 목표별 전략을 비교합니다.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                  <label className="flex items-center gap-1.5 font-semibold text-[var(--text-secondary)]">
                    학기 상한
                    <select
                      value={strategyMaxCredits}
                      onChange={(e) => setStrategyMaxCredits(Number(e.target.value))}
                      className="rounded-lg border border-[var(--border)] bg-white px-2 py-1 font-bold text-[var(--primary)]"
                    >
                      {[12, 15, 18, 19, 21, 22].map((cr) => (
                        <option key={cr} value={cr}>
                          {cr}학점{cr === 19 ? ' (일반 상한)' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-1.5 font-semibold text-[var(--text-secondary)]">
                    신규 예상
                    <select
                      value={strategyNewGrade}
                      onChange={(e) =>
                        setStrategyNewGrade(e.target.value as Exclude<LetterGrade, 'P' | 'NP'>)
                      }
                      className="rounded-lg border border-[var(--border)] bg-white px-2 py-1 font-bold text-[var(--primary)]"
                    >
                      {(['A+', 'A', 'B+', 'B', 'C+', 'F'] as const).map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-1 text-[12px] font-semibold text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      checked={strategyGradDeferred}
                      onChange={(e) => setStrategyGradDeferred(e.target.checked)}
                    />
                    졸업유예(재수강 불가)
                  </label>
                </div>
              </div>

              {/* Lightweight SVG Comparison Chart */}
              <div className="overflow-x-auto rounded-xl border border-slate-100 bg-white p-3">
                <svg viewBox="0 0 560 130" className="h-32 w-full min-w-[380px]">
                  {strategyReport.strategies.map((s, idx) => {
                    const y = 14 + idx * 23;
                    const gpaVal = s.projectedGpa ?? 0;
                    const barW = Math.round((gpaVal / 4.5) * 260);
                    return (
                      <g key={s.id}>
                        <text x="4" y={y + 12} fill="#0B2D6B" fontSize="11" fontWeight="700">
                          {s.title.replace(' 전략', '')}
                        </text>
                        <rect x="165" y={y + 2} width="260" height="12" rx="6" fill="#E6F0FF" />
                        <rect
                          x="165"
                          y={y + 2}
                          width={barW}
                          height="12"
                          rx="6"
                          fill={idx === 0 ? '#0B2D6B' : '#2F6EF7'}
                        />
                        <text x="435" y={y + 12} fill="#172033" fontSize="11" fontWeight="700">
                          {s.projectedGpa !== null ? s.projectedGpa.toFixed(2) : '-'} (+{s.earnedCreditsGain}학점)
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* Strategy Cards */}
              <div className="grid gap-3 sm:grid-cols-2">
                {strategyReport.strategies.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 text-[12.5px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[14px] font-extrabold text-[var(--primary)]">{s.title}</h3>
                      <span className="rounded-full bg-[var(--accent-tint)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--primary)]">
                        총 {s.totalLoadCredits}학점
                      </span>
                    </div>
                    <p className="font-semibold text-[var(--text-primary)]">{s.tagline}</p>
                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2 text-center">
                      <div>
                        <div className="text-[10.5px] text-slate-500">예상 평점</div>
                        <div className="font-extrabold text-[var(--primary)]">
                          {s.projectedGpa !== null ? s.projectedGpa.toFixed(2) : '-'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10.5px] text-slate-500">취득 증가</div>
                        <div className="font-extrabold text-emerald-700">+{s.earnedCreditsGain}학점</div>
                      </div>
                      <div>
                        <div className="text-[10.5px] text-slate-500">남은 졸업목표</div>
                        <div className="font-extrabold text-slate-800">
                          {s.remainingGradCredits !== null ? `${s.remainingGradCredits}학점` : '미설정'}
                        </div>
                      </div>
                    </div>
                    <ul className="space-y-0.5 text-[11.5px] text-slate-600">
                      <li>• 장점: {s.pros[0]}</li>
                      <li>• 유의: {s.cons[0]}</li>
                    </ul>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onGoToChatWithPrompt('학사경고 예방 해결 플랜 짜줘')}
                  className="rounded-xl border border-[var(--border)] bg-white px-3 py-1.5 text-[12px] font-semibold text-[var(--primary)] hover:bg-[var(--accent-tint)]"
                >
                  학사경고 해결 플랜 질문 →
                </button>
                <button
                  type="button"
                  onClick={() => onGoToChatWithPrompt('졸업유예랑 재수강 고민 해결 플랜 짜줘')}
                  className="rounded-xl border border-[var(--border)] bg-white px-3 py-1.5 text-[12px] font-semibold text-[var(--primary)] hover:bg-[var(--accent-tint)]"
                >
                  졸업유예 해결 플랜 질문 →
                </button>
                <button
                  type="button"
                  onClick={() => onGoToChatWithPrompt('휴학하고 복학할 때 해결 플랜 정리해줘')}
                  className="rounded-xl border border-[var(--border)] bg-white px-3 py-1.5 text-[12px] font-semibold text-[var(--primary)] hover:bg-[var(--accent-tint)]"
                >
                  휴학·복학 해결 플랜 질문 →
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ==================== TAB 2: PERSONAL TIMETABLE (P1) ==================== */}
      {tab === 'timetable' && (
        <div className="space-y-4">
          {/* Active Term Filter Setting */}
          <div className="flex flex-wrap items-end gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div>
              <label className="block text-[12px] font-semibold text-[var(--text-secondary)]">
                현재 활성 학기 (오늘의 단잇·다음 수업 기준)
              </label>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={2020}
                  max={2035}
                  placeholder="전체 연도"
                  value={activeYearInput}
                  onChange={(e) => setActiveYearInput(e.target.value)}
                  className="w-28 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-[13px]"
                />
                <select
                  value={activeSemesterInput}
                  onChange={(e) => setActiveSemesterInput(e.target.value as SemesterTerm | '')}
                  className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-[13px]"
                >
                  <option value="">전체 학기</option>
                  {SEMESTER_TERMS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={async () => {
                    const y = activeYearInput.trim() ? Number(activeYearInput) : null;
                    const s = activeSemesterInput || null;
                    await onUpdateProfile({
                      activeAcademicYear: y,
                      activeSemester: s,
                    });
                    showToast(
                      y && s
                        ? `현재 활성 학기를 ${y}년 ${s}로 설정했어요.`
                        : '활성 학기 필터를 해제(전체 학기 표시)했어요.'
                    );
                  }}
                  className="min-h-[34px] rounded-xl bg-[var(--primary)] px-3.5 py-1 text-[12.5px] font-semibold text-white hover:bg-[var(--primary-hover)]"
                >
                  활성 학기 저장
                </button>
              </div>
            </div>
          </div>

          {nextClass && (
            <div className="flex items-center gap-2 rounded-xl border border-[#dbeafe] bg-[var(--accent-tint)] px-4 py-3 text-[13.5px] font-semibold text-[var(--primary)]">
              <Clock className="h-4 w-4 text-[var(--accent)]" />
              오늘 다음 수업: {nextClass.courseName} ({nextClass.startTime}~{nextClass.endTime}
              {nextClass.room ? `, ${nextClass.room}` : ''})
            </div>
          )}

          {conflicts.length > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <strong>수업 시간 충돌 감지 ({conflicts.length}건):</strong>{' '}
                {conflicts
                  .map((c) => `${c.a.dayOfWeek}요일 ${c.a.courseName} ↔ ${c.b.courseName}`)
                  .join(', ')}
              </div>
            </div>
          )}

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!ttCourse.trim()) return;
              await onAddTimetable({
                academicYear: year,
                semester,
                courseName: ttCourse.trim(),
                dayOfWeek: ttDay,
                startTime: ttStart,
                endTime: ttEnd,
                room: ttRoom.trim() || undefined,
              });
              setTtCourse('');
              setTtRoom('');
              showToast('시간표에 수업을 추가했어요.');
            }}
            className="grid grid-cols-2 gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:grid-cols-6"
          >
            <input
              type="text"
              value={ttCourse}
              onChange={(e) => setTtCourse(e.target.value)}
              placeholder="과목명"
              className="col-span-2 rounded-lg border border-[var(--border)] px-3 py-2 text-[13px]"
              required
            />
            <select
              value={ttDay}
              onChange={(e) => setTtDay(e.target.value as DayOfWeekKo)}
              className="rounded-lg border border-[var(--border)] px-2.5 py-2 text-[13px]"
            >
              {DAYS.map((d) => (
                <option key={d} value={d}>
                  {d}요일
                </option>
              ))}
            </select>
            <input
              type="time"
              value={ttStart}
              onChange={(e) => setTtStart(e.target.value)}
              className="rounded-lg border border-[var(--border)] px-2.5 py-2 text-[13px]"
            />
            <input
              type="time"
              value={ttEnd}
              onChange={(e) => setTtEnd(e.target.value)}
              className="rounded-lg border border-[var(--border)] px-2.5 py-2 text-[13px]"
            />
            <button
              type="submit"
              className="rounded-xl bg-[var(--primary)] px-3 py-2 text-[13px] font-semibold text-white hover:bg-[var(--primary-hover)]"
            >
              수업 추가
            </button>
            <input
              type="text"
              value={ttRoom}
              onChange={(e) => setTtRoom(e.target.value)}
              placeholder="강의실 (선택, 예: 공학관 302)"
              className="col-span-2 rounded-lg border border-[var(--border)] px-3 py-1.5 text-[12px] sm:col-span-6"
            />
          </form>

          <div className="grid gap-3 sm:grid-cols-3">
            {DAYS.map((day) => {
              const items = snapshot.timetable
                .filter((t) => t.dayOfWeek === day)
                .sort((a, b) => a.startTime.localeCompare(b.startTime));
              return (
                <div
                  key={day}
                  className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5"
                >
                  <div className="mb-2 text-[13px] font-bold text-[var(--primary)]">{day}요일</div>
                  {items.length === 0 ? (
                    <p className="text-[12px] text-[#94a3b8]">등록된 수업 없음</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {items.map((it) => (
                        <li
                          key={it.id}
                          className="flex items-start justify-between rounded-lg bg-[var(--accent-tint)]/60 p-2 text-[12.5px]"
                        >
                          <div>
                            <div className="font-semibold text-[var(--primary)]">{it.courseName}</div>
                            <div className="text-[11px] text-[var(--text-secondary)]">
                              {it.startTime}~{it.endTime} {it.room ? `· ${it.room}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void onDeleteTimetable(it.id)}
                            className="text-slate-400 hover:text-rose-600"
                            aria-label={`${it.courseName} 시간표 삭제`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== TAB 3: TASKS & EXAMS (P1) ==================== */}
      {tab === 'tasks' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] text-[var(--text-secondary)]">
              브라우저 종료 시 백그라운드 푸시 알림은 지원되지 않으므로 ICS 내보내기를 함께 활용해 보세요.
            </p>
            <button
              type="button"
              disabled={snapshot.tasks.length === 0}
              onClick={() =>
                downloadText(
                  buildPersonalTasksIcs(snapshot.tasks),
                  'danit-personal-tasks.ics',
                  'text/calendar;charset=utf-8'
                )
              }
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[12px] font-semibold text-[var(--primary)] hover:bg-[var(--accent-tint)] disabled:opacity-50"
            >
              <Calendar className="h-3.5 w-3.5" />
              ICS 캘린더 내보내기
            </button>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!taskTitle.trim()) return;
              await onAddTask({
                title: taskTitle.trim(),
                kind: taskKind,
                courseName: taskCourse.trim() || undefined,
                dueDate: taskDate,
                priority: taskPriority,
                completed: false,
              });
              setTaskTitle('');
              showToast('일정이 등록되었어요.');
            }}
            className="grid grid-cols-2 gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:grid-cols-6"
          >
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="과제·시험 일정명"
              className="col-span-2 rounded-lg border border-[var(--border)] px-3 py-2 text-[13px]"
              required
            />
            <select
              value={taskKind}
              onChange={(e) => setTaskKind(e.target.value as PersonalTaskKind)}
              className="rounded-lg border border-[var(--border)] px-2.5 py-2 text-[13px]"
            >
              <option value="assignment">과제</option>
              <option value="exam">시험</option>
              <option value="personal">개인 일정</option>
            </select>
            <input
              type="date"
              value={taskDate}
              onChange={(e) => setTaskDate(e.target.value)}
              className="rounded-lg border border-[var(--border)] px-2.5 py-2 text-[13px]"
            />
            <select
              value={taskPriority}
              onChange={(e) => setTaskPriority(e.target.value as PersonalTaskPriority)}
              className="rounded-lg border border-[var(--border)] px-2.5 py-2 text-[13px]"
            >
              <option value="high">높음</option>
              <option value="medium">보통</option>
              <option value="low">낮음</option>
            </select>
            <button
              type="submit"
              className="rounded-xl bg-[var(--primary)] px-3 py-2 text-[13px] font-semibold text-white hover:bg-[var(--primary-hover)]"
            >
              일정 추가
            </button>
            <input
              type="text"
              value={taskCourse}
              onChange={(e) => setTaskCourse(e.target.value)}
              placeholder="관련 과목명 (선택)"
              className="col-span-2 rounded-lg border border-[var(--border)] px-3 py-1.5 text-[12px] sm:col-span-6"
            />
          </form>

          <div className="space-y-2">
            {snapshot.tasks.length === 0 ? (
              <p className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-[13px] text-[var(--text-secondary)]">
                등록된 과제나 시험 일정이 없어요.
              </p>
            ) : (
              snapshot.tasks.map((t) => {
                const diff = daysUntil(t.dueDate);
                const ddayLabel = diff === 0 ? 'D-Day' : diff > 0 ? `D-${diff}` : `D+${Math.abs(diff)}`;
                return (
                  <div
                    key={t.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
                      t.completed
                        ? 'border-emerald-200 bg-emerald-50/50'
                        : 'border-[var(--border)] bg-[var(--surface)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => void onToggleTask(t.id)}
                        aria-label={`${t.title} 완료 전환`}
                      >
                        {t.completed ? (
                          <CheckSquare className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <Square className="h-4 w-4 text-slate-400" />
                        )}
                      </button>
                      <div>
                        <div
                          className={`text-[14px] font-semibold ${
                            t.completed ? 'line-through text-emerald-900' : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {t.courseName ? `[${t.courseName}] ` : ''}
                          {t.title}
                        </div>
                        <div className="text-[12px] text-[var(--text-secondary)]">
                          {t.dueDate} · {t.kind === 'exam' ? '시험' : t.kind === 'assignment' ? '과제' : '개인'}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-[var(--accent-tint)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--primary)]">
                        {ddayLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => void onDeleteTask(t.id)}
                        aria-label={`${t.title} 삭제`}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 4: BACKUP, RESTORE & PRIVACY (P0) ==================== */}
      {tab === 'backup' && (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-[13px] text-amber-950">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div className="space-y-1">
              <p className="font-bold">로컬 저장 및 개인정보 안내</p>
              <p>
                개인 성적·시간표·일정은 외부 서버로 전송되지 않고 이 브라우저의 IndexedDB에만 저장됩니다.
                브라우저 캐시·사이트 데이터를 삭제하면 기록이 사라질 수 있으므로 주기적으로 JSON 백업을 권장합니다.
                (로컬 저장은 별도 암호화가 아니므로 공용 PC에서는 사용 후 전체 삭제를 이용해 주세요.)
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <h3 className="text-[14px] font-bold text-[var(--primary)]">백업 및 내보내기</h3>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadText(
                      serializePersonalBackup(snapshot),
                      `danit-personal-backup-${getKstTodayIso()}.json`,
                      'application/json;charset=utf-8'
                    )
                  }
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[var(--primary)] px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-[var(--primary-hover)]"
                >
                  <Download className="h-4 w-4" />
                  JSON 전체 백업
                </button>
                <button
                  type="button"
                  disabled={snapshot.courses.length === 0}
                  onClick={() =>
                    downloadText(
                      exportCoursesToCsv(snapshot.courses),
                      `danit-grades-${getKstTodayIso()}.csv`,
                      'text/csv;charset=utf-8'
                    )
                  }
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-white px-3.5 py-2 text-[13px] font-semibold text-[var(--primary)] hover:bg-[var(--accent-tint)] disabled:opacity-50"
                >
                  <GraduationCap className="h-4 w-4" />
                  CSV 성적 내보내기
                </button>
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <h3 className="text-[14px] font-bold text-[var(--primary)]">JSON 백업 복원 (검증 · 미리보기)</h3>
              <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--accent)] bg-[var(--accent-tint)] px-3.5 py-2 text-[13px] font-semibold text-[var(--primary)] hover:bg-[#dbeafe]">
                <Upload className="h-4 w-4" />
                백업 파일 선택 (.json)
                <input type="file" accept=".json,application/json" onChange={handleBackupFilePick} className="hidden" />
              </label>

              {restorePreview && (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] p-3 text-[12.5px]">
                  {!restorePreview.valid ? (
                    <p className="font-semibold text-rose-700">{restorePreview.error}</p>
                  ) : (
                    <div className="space-y-2">
                      <p className="font-semibold text-[var(--primary)]">
                        복원 미리보기: 과목 총 {restorePreview.totalCoursesInBackup}건 (신규{' '}
                        {restorePreview.newCoursesCount}건 · 중복 {restorePreview.duplicateCoursesCount}건),
                        시간표 {restorePreview.timetableCount}건, 일정 {restorePreview.tasksCount}건
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!restorePreview.snapshot) return;
                            await onRestoreBackup(restorePreview.snapshot, 'merge');
                            setRestorePreview(null);
                            showToast('백업 데이터를 기존 기록과 병합 복원했어요.');
                          }}
                          className="rounded-lg bg-[var(--primary)] px-3 py-1.5 font-semibold text-white"
                        >
                          중복 제외 병합 복원
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!restorePreview.snapshot) return;
                            await onRestoreBackup(restorePreview.snapshot, 'replace');
                            setRestorePreview(null);
                            showToast('백업 데이터로 전체 덮어쓰기 복원했어요.');
                          }}
                          className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-semibold text-amber-900"
                        >
                          전체 덮어쓰기
                        </button>
                        <button
                          type="button"
                          onClick={() => setRestorePreview(null)}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-600"
                        >
                          취소
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-rose-200 bg-white p-4">
            <h3 className="text-[14px] font-bold text-rose-700">개인 데이터 삭제</h3>
            <p className="mt-1 text-[12.5px] text-[var(--text-secondary)]">
              삭제된 로컬 기록은 백업 파일이 없으면 복구할 수 없습니다.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  await onClearGrades();
                  showToast('성적 데이터만 삭제했어요.');
                }}
                className="min-h-[36px] rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-[12.5px] font-semibold text-rose-700 hover:bg-rose-100"
              >
                성적 데이터만 삭제
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onClearAll();
                  showToast('모든 MY 단잇 개인 데이터를 삭제했어요.');
                }}
                className="min-h-[36px] rounded-xl bg-rose-600 px-3.5 py-1.5 text-[12.5px] font-semibold text-white hover:bg-rose-700"
              >
                전체 개인 데이터 삭제
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
