import { useMemo, useState } from 'react';
import { AlertTriangle, Calculator, Plus, RefreshCw, Scale, Target, Trash2 } from 'lucide-react';
import {
  calculateGpa,
  calculateNextSemesterGpa,
  GRADE_POINTS,
  RETAKE_ELIGIBLE_GRADES,
  simulateCreditWaiver,
  simulateRetake,
  type CourseItem,
  type LetterGrade,
} from '../services/gpaCalculator';
import {
  calculateRequiredGradeFromRawQP,
  type PersonalAcademicSummary,
} from '../services/personal/academicMetrics';
import type { PersonalAcademicSnapshot } from '../types/personal';
import type { Article } from '../types/regulation';

interface GpaSimulatorPageProps {
  articleMap: Map<string, Article>;
  onOpenArticle: (article: Article) => void;
  personalSnapshot?: PersonalAcademicSnapshot;
  personalSummary?: PersonalAcademicSummary;
}

const ALL_GRADES: LetterGrade[] = ['A+', 'A', 'B+', 'B', 'C+', 'C', 'D+', 'D', 'F', 'P', 'NP'];
const RETAKE_TARGET_GRADES: Array<Exclude<LetterGrade, 'P' | 'NP'>> = ['A', 'B+', 'B', 'C+', 'A+'];

const INITIAL_COURSES: CourseItem[] = [
  { id: 'c1', name: '전공기초 A', credits: 3, grade: 'A' },
  { id: 'c2', name: '교양필수 B', credits: 3, grade: 'B+' },
  { id: 'c3', name: '전공필수 C', credits: 3, grade: 'C+' },
  { id: 'c4', name: '전공선택 D', credits: 3, grade: 'D+' },
  { id: 'c5', name: '채플 / 사회봉사 (P/F)', credits: 2, grade: 'P' },
];

type SimTab = 'overall' | 'target' | 'retake' | 'waiver';

export function GpaSimulatorPage({
  articleMap,
  onOpenArticle,
  personalSnapshot,
  personalSummary,
}: GpaSimulatorPageProps) {
  const [tab, setTab] = useState<SimTab>('overall');
  const [dataSource, setDataSource] = useState<'sample' | 'personal'>('sample');
  const [courses, setCourses] = useState<CourseItem[]>(INITIAL_COURSES);
  const [gradRequiredCredits, setGradRequiredCredits] = useState<number | null>(
    personalSnapshot?.profile.graduationTargetCredits ?? null
  );

  // Target & Next semester state
  const [nextCredits, setNextCredits] = useState(18);
  const [nextGrade, setNextGrade] = useState<Exclude<LetterGrade, 'P' | 'NP'>>('A');
  const [targetGpa, setTargetGpa] = useState(3.8);
  const [remainingGpaCredits, setRemainingGpaCredits] = useState(30);

  // Retake simulation state
  const [retakeSelections, setRetakeSelections] = useState<
    Record<string, Exclude<LetterGrade, 'P' | 'NP'>>
  >({ c3: 'A', c4: 'A' });
  const [isGradDeferred, setIsGradDeferred] = useState(false);

  // Credit waiver simulation state
  const [waiveIds, setWaiveIds] = useState<string[]>(['c4']);
  const [completedSemesters, setCompletedSemesters] = useState(5);
  const [prevWaived, setPrevWaived] = useState(0);
  const [isExcludedCollege, setIsExcludedCollege] = useState(false);

  const summary = useMemo(() => calculateGpa(courses), [courses]);

  const rawQualityPoints = useMemo(
    () =>
      courses.reduce((sum, c) => {
        if (c.grade === 'P' || c.grade === 'NP') return sum;
        return sum + GRADE_POINTS[c.grade] * c.credits;
      }, 0),
    [courses]
  );

  const loadFromMyDanit = () => {
    if (!personalSnapshot || !personalSummary) return;
    const superseded = new Set(personalSummary.supersededCourseIds);
    const activeConfirmed = personalSnapshot.courses
      .filter((c) => c.gradeStatus === 'confirmed' && !superseded.has(c.id))
      .map<CourseItem>((c) => ({
        id: c.id,
        name: `${c.courseName} (${c.academicYear}-${c.semester})`,
        credits: c.credits,
        grade: c.grade,
      }));
    if (activeConfirmed.length === 0) return;
    setCourses(activeConfirmed);
    setDataSource('personal');
    setRetakeSelections({});
    setWaiveIds([]);
    if (personalSnapshot.profile.graduationTargetCredits !== null) {
      setGradRequiredCredits(personalSnapshot.profile.graduationTargetCredits);
    }
    if (personalSnapshot.profile.targetGpa !== null) {
      setTargetGpa(personalSnapshot.profile.targetGpa);
    }
  };

  const resetToSample = () => {
    setCourses(INITIAL_COURSES);
    setDataSource('sample');
    setRetakeSelections({ c3: 'A', c4: 'A' });
    setWaiveIds(['c4']);
  };

  const nextProj = useMemo(
    () =>
      calculateNextSemesterGpa(summary.gpa, summary.gpaCredits, [
        { id: 'next', name: '다음 학기 예상', credits: nextCredits, grade: nextGrade },
      ]),
    [summary, nextCredits, nextGrade]
  );

  const targetRes = useMemo(
    () =>
      calculateRequiredGradeFromRawQP(
        rawQualityPoints,
        summary.gpaCredits,
        targetGpa,
        remainingGpaCredits
      ),
    [rawQualityPoints, summary.gpaCredits, targetGpa, remainingGpaCredits]
  );

  const retakeRes = useMemo(() => {
    const actions = Object.entries(retakeSelections).map(([courseId, targetGrade]) => ({
      courseId,
      targetGrade,
    }));
    return simulateRetake(courses, actions, { isGraduationDeferred: isGradDeferred });
  }, [courses, retakeSelections, isGradDeferred]);

  const waiverRes = useMemo(
    () =>
      simulateCreditWaiver(courses, waiveIds, {
        completedSemesters,
        previouslyWaivedCredits: prevWaived,
        isExcludedCollege,
        isGraduationDeferred: isGradDeferred,
      }),
    [courses, waiveIds, completedSemesters, prevWaived, isExcludedCollege, isGradDeferred]
  );

  const addCourse = () => {
    setCourses((prev) => [
      ...prev,
      { id: `c-${Date.now()}`, name: `새 과목 ${prev.length + 1}`, credits: 3, grade: 'B+' },
    ]);
  };

  const updateCourse = (id: string, patch: Partial<CourseItem>) => {
    setCourses((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const removeCourse = (id: string) => {
    setCourses((prev) => prev.filter((c) => c.id !== id));
    setWaiveIds((prev) => prev.filter((x) => x !== id));
    setRetakeSelections((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const remainingGrad =
    gradRequiredCredits !== null ? Math.max(0, gradRequiredCredits - summary.earnedCredits) : null;
  const confirmedPersonalCount = personalSnapshot
    ? personalSnapshot.courses.filter((c) => c.gradeStatus === 'confirmed').length
    : 0;
  const art7 = articleMap.get('DKU-2-1-2-ARTICLE-7');
  const art7_3 = articleMap.get('DKU-2-1-2-ARTICLE-7-3');
  const art12 = articleMap.get('DKU-2-1-2-ARTICLE-12');

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 px-4 py-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-[#0a2a5e]">
            <Calculator className="h-5 w-5" />
            학점 관리 & 학칙 기반 시뮬레이터
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            단순 평점 계산과 단국대학교 학칙 시행세칙(제7조 재수강 · 제7조의3 학점포기 · 제12조
            성적평가)을 반영한 시뮬레이션을 구분하여 제공합니다. 모든 입력은 브라우저에서만 계산됩니다.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 text-xs">
          {art12 && (
            <button
              type="button"
              onClick={() => onOpenArticle(art12)}
              className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 font-medium text-[#0a2a5e] hover:bg-blue-50"
            >
              제12조(성적평가)
            </button>
          )}
          {art7 && (
            <button
              type="button"
              onClick={() => onOpenArticle(art7)}
              className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 font-medium text-[#0a2a5e] hover:bg-blue-50"
            >
              제7조(재수강)
            </button>
          )}
          {art7_3 && (
            <button
              type="button"
              onClick={() => onOpenArticle(art7_3)}
              className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 font-medium text-[#0a2a5e] hover:bg-blue-50"
            >
              제7조의3(학점포기)
            </button>
          )}
        </div>
      </div>

      {/* Data Source Isolation Banner (Sample vs MY DAN:IT Read-Only Copy) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#dbeafe] bg-[#eef4ff]/70 px-4 py-3 text-xs">
        <div className="space-y-0.5">
          <span className="inline-flex items-center gap-1.5 font-bold text-[#0a2a5e]">
            현재 시뮬레이션 기준:{' '}
            {dataSource === 'personal'
              ? 'MY 단잇 내 확정 성적 복사본 (원본 DB 미변경)'
              : '예시 데이터 (실제 개인 성적 아님)'}
          </span>
          <p className="text-[11px] text-slate-600">
            이 화면에서 과목을 수정하거나 재수강·학점포기를 시험해도 MY 단잇에 저장된 실제 성적은 변경되지 않습니다.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {confirmedPersonalCount > 0 && (
            <button
              type="button"
              onClick={loadFromMyDanit}
              className="rounded-xl bg-[#0a2a5e] px-3 py-1.5 font-semibold text-white hover:bg-[#14499b]"
            >
              MY 단잇 성적 불러오기 ({confirmedPersonalCount}과목)
            </button>
          )}
          {dataSource === 'personal' && (
            <button
              type="button"
              onClick={resetToSample}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
            >
              예시 데이터로 전환
            </button>
          )}
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-blue-100 bg-[#0a2a5e] p-4 text-white">
          <p className="text-xs text-blue-200">현재 평점평균 (4.5 만점)</p>
          <p className="mt-1 text-2xl font-extrabold">{summary.gpa.toFixed(2)}</p>
          <p className="mt-0.5 text-[11px] text-blue-200">평점반영 {summary.gpaCredits}학점 (P/F 제외)</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">총 취득학점 (P 포함)</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">{summary.earnedCredits}학점</p>
          <p className="mt-0.5 text-[11px] text-slate-500">P 과목 {summary.passCredits}학점 포함</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">
            남은 졸업학점 ({gradRequiredCredits !== null ? `기준 ${gradRequiredCredits}` : '목표 미설정'})
          </p>
          <p className="mt-1 text-2xl font-extrabold text-[#14499b]">
            {remainingGrad !== null ? `${remainingGrad}학점` : '미설정'}
          </p>
          {gradRequiredCredits !== null && (
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full bg-[#14499b]"
                style={{
                  width: `${Math.min(100, Math.round((summary.earnedCredits / Math.max(1, gradRequiredCredits)) * 100))}%`,
                }}
              />
            </div>
          )}
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <label className="text-xs font-medium text-slate-500">
            졸업 요구학점 (시뮬레이션용)
            <input
              type="number"
              min={60}
              max={200}
              placeholder="예: 130 (학과별 상이)"
              value={gradRequiredCredits ?? ''}
              onChange={(e) =>
                setGradRequiredCredits(e.target.value ? Number(e.target.value) : null)
              }
              className="mt-1.5 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm font-bold text-slate-900"
            />
          </label>
          <p className="mt-1 text-[10px] text-slate-400">
            학과·입학연도별 상이 (기본 130학점을 자동 확정하지 않음)
          </p>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5">
        {(
          [
            { id: 'overall', label: '과목 입력 & 전체 평점', icon: Calculator },
            { id: 'target', label: '다음 학기 & 목표 평점', icon: Target },
            { id: 'retake', label: '재수강 시뮬레이션 (제7조)', icon: RefreshCw },
            { id: 'waiver', label: '학점포기 시뮬레이션 (제7조의3)', icon: Scale },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === id ? 'bg-[#0a2a5e] text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: Overall GPA & Course list */}
      {tab === 'overall' && (
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">수강 과목 목록 (단순 가중평균 + P/F 구분)</h2>
              <p className="text-xs text-slate-500">
                P 과목은 취득학점에 포함되지만 평점 분모에서 제외되며, F·NP는 취득학점에서 제외됩니다.
              </p>
            </div>
            <button
              type="button"
              onClick={addCourse}
              className="inline-flex items-center gap-1 rounded-xl bg-[#0a2a5e] px-3 py-2 text-xs font-semibold text-white hover:bg-[#14499b]"
            >
              <Plus className="h-3.5 w-3.5" />
              과목 추가
            </button>
          </div>

          <div className="space-y-2">
            {courses.map((c) => (
              <div
                key={c.id}
                className="grid grid-cols-12 items-center gap-2 rounded-xl border border-slate-100 bg-slate-50/80 p-2.5"
              >
                <input
                  type="text"
                  value={c.name}
                  onChange={(e) => updateCourse(c.id, { name: e.target.value })}
                  className="col-span-6 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 sm:col-span-6"
                  aria-label="과목명"
                />
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={c.credits}
                  onChange={(e) => updateCourse(c.id, { credits: Math.max(1, Number(e.target.value) || 1) })}
                  className="col-span-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-center text-xs font-semibold text-slate-900"
                  aria-label="학점"
                />
                <select
                  value={c.grade}
                  onChange={(e) => updateCourse(c.id, { grade: e.target.value as LetterGrade })}
                  className="col-span-3 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-900"
                  aria-label="성적"
                >
                  {ALL_GRADES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => removeCourse(c.id)}
                  aria-label="과목 삭제"
                  className="col-span-1 flex justify-center text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* TAB 2: Next Semester & Target GPA */}
      {tab === 'target' && (
        <div className="grid gap-4 md:grid-cols-2">
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-bold text-[#0a2a5e]">다음 학기 예상 평점 (단순 가중평균)</h2>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-medium text-slate-600">예상 수강학점</span>
                <input
                  type="number"
                  min={1}
                  max={26}
                  value={nextCredits}
                  onChange={(e) => setNextCredits(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-600">예상 평균 등급</span>
                <select
                  value={nextGrade}
                  onChange={(e) => setNextGrade(e.target.value as Exclude<LetterGrade, 'P' | 'NP'>)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold"
                >
                  {(['A+', 'A', 'B+', 'B', 'C+', 'C', 'D+', 'D', 'F'] as const).map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="rounded-xl bg-blue-50 p-4">
              <p className="text-xs text-slate-600">다음 학기 반영 후 예상 누적 평점</p>
              <p className="mt-1 text-2xl font-extrabold text-[#0a2a5e]">
                {nextProj.projectedGpa.toFixed(2)}
                <span className="ml-2 text-xs font-medium text-slate-600">
                  (현재 {summary.gpa.toFixed(2)} →{' '}
                  {nextProj.projectedGpa >= summary.gpa ? '+' : ''}
                  {(nextProj.projectedGpa - summary.gpa).toFixed(2)})
                </span>
              </p>
            </div>
          </section>

          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-bold text-[#0a2a5e]">목표 평점 달성 필요 성적</h2>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-medium text-slate-600">목표 누적 평점</span>
                <input
                  type="number"
                  step={0.05}
                  min={1.0}
                  max={4.5}
                  value={targetGpa}
                  onChange={(e) => setTargetGpa(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-600">남은 평점반영 학점</span>
                <input
                  type="number"
                  min={1}
                  max={140}
                  value={remainingGpaCredits}
                  onChange={(e) => setRemainingGpaCredits(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold"
                />
              </label>
            </div>
            <div
              className={`rounded-xl p-4 text-xs leading-relaxed ${
                targetRes.achievable
                  ? 'border border-emerald-200 bg-emerald-50 text-emerald-950'
                  : 'border border-rose-200 bg-rose-50 text-rose-950'
              }`}
            >
              <p className="text-lg font-extrabold">
                필요 평균 평점: {targetRes.requiredGpa.toFixed(2)} / 4.50
              </p>
              <p className="mt-1">{targetRes.message}</p>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: Retake Simulation (DKU Rule 2-1-2 Art. 7) */}
      {tab === 'retake' && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#0a2a5e]">
                동일과목 재수강 시뮬레이션 (학칙 시행세칙 제7조 적용)
              </h2>
              <p className="text-xs text-slate-500">
                C+ 이하 과목만 대상 · 재수강 최고 성적 A(4.0) 제한 · 한 학기 최대 6학점 · 기존 성적 삭제
              </p>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={isGradDeferred}
                onChange={(e) => setIsGradDeferred(e.target.checked)}
              />
              학사학위취득유예자 여부
            </label>
          </div>

          <div className="space-y-2">
            {courses
              .filter((c) => RETAKE_ELIGIBLE_GRADES.includes(c.grade))
              .map((c) => {
                const selected = retakeSelections[c.id];
                return (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs"
                  >
                    <label className="flex items-center gap-2 font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={Boolean(selected)}
                        onChange={(e) => {
                          setRetakeSelections((prev) => {
                            const next = { ...prev };
                            if (e.target.checked) next[c.id] = 'A';
                            else delete next[c.id];
                            return next;
                          });
                        }}
                      />
                      {c.name} ({c.credits}학점 · 현재 {c.grade})
                    </label>
                    {selected && (
                      <div className="flex items-center gap-2">
                        <span className="text-slate-500">목표 성적:</span>
                        <select
                          value={selected}
                          onChange={(e) =>
                            setRetakeSelections((prev) => ({
                              ...prev,
                              [c.id]: e.target.value as Exclude<LetterGrade, 'P' | 'NP'>,
                            }))
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold"
                        >
                          {RETAKE_TARGET_GRADES.map((g) => (
                            <option key={g} value={g}>
                              {g} {g === 'A+' ? '(학칙상 A로 보정)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                );
              })}
            {courses.filter((c) => RETAKE_ELIGIBLE_GRADES.includes(c.grade)).length === 0 && (
              <p className="rounded-xl bg-slate-50 p-4 text-xs text-slate-500">
                현재 과목 목록에 C+ 이하 재수강 가능 과목이 없습니다.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4">
            <p className="text-xs font-semibold text-[#0a2a5e]">
              학칙 적용 재수강 시뮬레이션 결과 (선택 {retakeRes.retakeCreditsUsed}학점)
            </p>
            <p className="mt-1 text-2xl font-extrabold text-[#0a2a5e]">
              {retakeRes.before.gpa.toFixed(2)} → {retakeRes.after.gpa.toFixed(2)}
              <span className="ml-2 text-sm font-bold text-emerald-700">
                ({retakeRes.deltaGpa >= 0 ? '+' : ''}
                {retakeRes.deltaGpa.toFixed(2)})
              </span>
            </p>
          </div>

          {retakeRes.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
              <div className="mb-1 flex items-center gap-1 font-bold">
                <AlertTriangle className="h-3.5 w-3.5" />
                학칙 적용 주의사항
              </div>
              <ul className="list-disc space-y-1 pl-4">
                {retakeRes.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* TAB 4: Credit Waiver Simulation (DKU Rule 2-1-2 Art. 7-3) */}
      {tab === 'waiver' && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div>
            <h2 className="text-sm font-bold text-[#0a2a5e]">
              학점포기 시뮬레이션 (학칙 시행세칙 제7조의3 적용)
            </h2>
            <p className="text-xs text-slate-500">
              4개 학기 이상 이수 재학생 · 졸업 시까지 최대 6학점 · W 표기(평점·취득학점 모두 제외) ·
              의·치·약 및 졸업유예자 제외
            </p>
          </div>

          <div className="grid gap-3 rounded-xl bg-slate-50 p-3.5 text-xs sm:grid-cols-4">
            <label className="space-y-1">
              <span className="font-semibold text-slate-700">이수 학기 수</span>
              <input
                type="number"
                min={1}
                max={12}
                value={completedSemesters}
                onChange={(e) => setCompletedSemesters(Number(e.target.value) || 1)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-bold"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-slate-700">기사용 포기학점</span>
              <input
                type="number"
                min={0}
                max={6}
                value={prevWaived}
                onChange={(e) => setPrevWaived(Number(e.target.value) || 0)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-bold"
              />
            </label>
            <label className="flex items-center gap-2 pt-4 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={isExcludedCollege}
                onChange={(e) => setIsExcludedCollege(e.target.checked)}
              />
              의·치·약대 소속
            </label>
            <label className="flex items-center gap-2 pt-4 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={isGradDeferred}
                onChange={(e) => setIsGradDeferred(e.target.checked)}
              />
              학사학위취득유예자
            </label>
          </div>

          <div className="space-y-2">
            {courses.map((c) => {
              const checked = waiveIds.includes(c.id);
              return (
                <label
                  key={c.id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs"
                >
                  <span className="flex items-center gap-2 font-semibold text-slate-800">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setWaiveIds((prev) =>
                          e.target.checked ? [...prev, c.id] : prev.filter((x) => x !== c.id)
                        )
                      }
                    />
                    {c.name} ({c.credits}학점 · {c.grade})
                  </span>
                  {checked && (
                    <span className="rounded bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">
                      W 처리 예정
                    </span>
                  )}
                </label>
              );
            })}
          </div>

          <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4">
            <p className="text-xs font-semibold text-[#0a2a5e]">
              학점포기 반영 결과 (포기 {waiverRes.waivedCredits}학점 / 취득학점{' '}
              {waiverRes.before.earnedCredits} → {waiverRes.after.earnedCredits}학점)
            </p>
            <p className="mt-1 text-2xl font-extrabold text-[#0a2a5e]">
              {waiverRes.before.gpa.toFixed(2)} → {waiverRes.after.gpa.toFixed(2)}
              <span className="ml-2 text-sm font-bold text-emerald-700">
                ({waiverRes.deltaGpa >= 0 ? '+' : ''}
                {waiverRes.deltaGpa.toFixed(2)})
              </span>
            </p>
          </div>

          {waiverRes.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
              <div className="mb-1 flex items-center gap-1 font-bold">
                <AlertTriangle className="h-3.5 w-3.5" />
                학칙 적용 주의사항
              </div>
              <ul className="list-disc space-y-1 pl-4">
                {waiverRes.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
