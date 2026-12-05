import type {
  PersonalAcademicProfile,
  PersonalCourseRecord,
  PersonalTaskItem,
} from '../../types/personal';
import {
  GRADE_POINTS,
  RETAKE_MAX_CREDITS_PER_SEMESTER,
  RETAKE_MAX_GRADE_POINT,
  roundGpa,
  type LetterGrade,
} from '../gpaCalculator';
import { computePersonalAcademicSummary } from './academicMetrics';
import { computeDeterministicRetakeStrategy } from './retakeStrategy';

export type HealthCheckStatus = '충족' | '미충족' | '확인 필요' | '해당 없음';

export interface AcademicHealthCheckItem {
  id: string;
  title: string;
  status: HealthCheckStatus;
  summary: string;
  detail: string;
  regulationIds: string[];
  actionLabel?: string;
}

export interface AcademicHealthReport {
  generatedAt: number;
  hasPersonalCourses: boolean;
  counts: Record<HealthCheckStatus, number>;
  items: AcademicHealthCheckItem[];
  caveat: string;
}

export interface AcademicWarningTermEvaluation {
  termKey: string;
  academicYear: number;
  semester: '1학기' | '2학기';
  rawTermGpa: number | null;
  failedCourseCount: number;
  failedCredits: number;
  triggeredByLowGpa: boolean; // 학칙 제27조: 평점평균 1.5 미만
  triggeredByFails: boolean; // 학칙 제27조: 2과목 이상 과락 AND 동시에 6학점 이상 과락
  triggered: boolean;
}

export interface StudyStrategyOption {
  id: 'max_gpa' | 'max_credits' | 'min_load' | 'balanced' | 'custom_target';
  title: string;
  tagline: string;
  retakeCourses: PersonalCourseRecord[];
  retakeCredits: number;
  newCourseCredits: number;
  totalLoadCredits: number;
  projectedGpa: number | null;
  deltaGpa: number | null;
  projectedEarnedCredits: number;
  earnedCreditsGain: number;
  remainingGradCredits: number | null;
  appliedRegulations: string[];
  assumptions: string[];
  pros: string[];
  cons: string[];
}

export interface StudyStrategyReport {
  baseGpa: number | null;
  baseEarnedCredits: number;
  baseGpaCredits: number;
  userMaxSemesterCredits: number;
  officialGeneralLimitCredits: number; // 학칙 시행세칙 제4조 일반 19학점 상한
  isGraduationDeferred: boolean;
  assumedNewGrade: Exclude<LetterGrade, 'P' | 'NP'>;
  strategies: StudyStrategyOption[];
  officialCaveats: string[];
}

export interface AcademicAdminResolutionPlan {
  topic: 'academic_warning' | 'leave_return' | 'graduation_deferral' | 'retake_vs_waiver';
  title: string;
  conclusion: string;
  situationAnalysis: string;
  regulationIds: string[];
  applicableConditions: string[];
  optionComparison: Array<{ option: string; benefit: string; risk: string }>;
  requiredDocuments: string[];
  departmentContact: string;
  suggestedSchedulePrompt: string;
}

export const OFFICIAL_GENERAL_SEMESTER_CREDIT_LIMIT = 19; // 학칙 시행세칙 제4조 제1항
export const ACADEMIC_WARNING_GPA_THRESHOLD = 1.5; // 학칙 제27조 제1호 (2026.8.31. 개정 기준)

function formatIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Evaluates regular semesters (1학기/2학기) against 단국대학교 학칙 제27조 (학사경고):
 * - 해당 학기 원시 평점평균 1.5 미만 (1.49 -> triggered, 1.50 -> NOT triggered)
 * - 2과목 이상 과락(F/NP) AND 동시에 6학점 이상 과락
 * IMPORTANT: Uses ORIGINAL confirmed courses of each semester (never erases historical
 * warning triggers even if a course was later retaken!).
 */
export function evaluateAcademicWarningTerms(
  courses: PersonalCourseRecord[]
): AcademicWarningTermEvaluation[] {
  const regularTermMap = new Map<string, PersonalCourseRecord[]>();
  for (const c of courses) {
    if (c.gradeStatus !== 'confirmed') continue;
    if (c.semester !== '1학기' && c.semester !== '2학기') continue;
    const key = `${c.academicYear}-${c.semester}`;
    const list = regularTermMap.get(key) ?? [];
    list.push(c);
    regularTermMap.set(key, list);
  }

  const results: AcademicWarningTermEvaluation[] = [];
  for (const [termKey, termCourses] of regularTermMap.entries()) {
    let termQP = 0;
    let termGpaCr = 0;
    let failedCourseCount = 0;
    let failedCredits = 0;

    for (const c of termCourses) {
      if (c.grade === 'F') {
        failedCourseCount += 1;
        failedCredits += c.credits;
        termGpaCr += c.credits; // F contributes 0 QP and counts in GPA denominator
      } else if (c.grade === 'NP') {
        failedCourseCount += 1;
        failedCredits += c.credits;
      } else if (c.grade !== 'P') {
        termQP += GRADE_POINTS[c.grade] * c.credits;
        termGpaCr += c.credits;
      }
    }

    const rawTermGpa = termGpaCr > 0 ? termQP / termGpaCr : null;
    const triggeredByLowGpa = rawTermGpa !== null && rawTermGpa < ACADEMIC_WARNING_GPA_THRESHOLD - 1e-9;
    const triggeredByFails = failedCourseCount >= 2 && failedCredits >= 6;

    results.push({
      termKey,
      academicYear: termCourses[0].academicYear,
      semester: termCourses[0].semester as '1학기' | '2학기',
      rawTermGpa,
      failedCourseCount,
      failedCredits,
      triggeredByLowGpa,
      triggeredByFails,
      triggered: triggeredByLowGpa || triggeredByFails,
    });
  }

  return results.sort(
    (a, b) => a.academicYear - b.academicYear || (a.semester === '1학기' ? -1 : 1)
  );
}

/**
 * Core Feature 1: 나의 학사 건강진단 (Academic Health Check)
 * Grounded strictly in official DKU rules (학칙 제26조·제27조·제47조, 시행세칙 제7조·제7조의3).
 * Never asserts "학사경고 미해당 확정" on partial local data and never assumes 130 graduation credits.
 */
export function runAcademicHealthCheck(params: {
  courses: PersonalCourseRecord[];
  profile: PersonalAcademicProfile;
  tasks: PersonalTaskItem[];
  now?: Date;
}): AcademicHealthReport {
  const { courses, profile, tasks } = params;
  const now = params.now ?? new Date();
  const todayIso = formatIsoDate(now);
  const summary = computePersonalAcademicSummary(courses, profile);
  const items: AcademicHealthCheckItem[] = [];

  // 1. 졸업 목표 대비 부족한 학점
  const gp = summary.graduationProgress;
  if (gp.targetCredits === null) {
    items.push({
      id: 'grad_credits',
      title: '졸업 목표 대비 학점',
      status: '확인 필요',
      summary: `현재 취득 ${gp.earnedCredits}학점 · 졸업 목표학점 미설정`,
      detail:
        '학과·입학연도별 졸업요구학점이 달라 기본 130학점을 자동 적용하지 않았습니다. MY 단잇에서 본인 학과 기준 졸업 목표학점을 설정해 주세요.',
      regulationIds: ['DKU-2-1-1-ARTICLE-47'],
      actionLabel: 'MY 단잇에서 졸업 목표학점 설정',
    });
  } else if (gp.remainingCredits === 0) {
    items.push({
      id: 'grad_credits',
      title: '졸업 목표 대비 학점',
      status: '충족',
      summary: `사용자 설정 목표(${gp.targetCredits}학점) 대비 ${gp.earnedCredits}학점 취득 (100%)`,
      detail:
        '사용자 입력 기준 목표 학점을 채웠습니다. 공식 졸업 가능 여부는 반드시 단국대 포털 졸업자가진단에서 최종 확인해야 합니다.',
      regulationIds: ['DKU-2-1-1-ARTICLE-47'],
    });
  } else {
    items.push({
      id: 'grad_credits',
      title: '졸업 목표 대비 학점',
      status: '미충족',
      summary: `목표 ${gp.targetCredits}학점 중 ${gp.earnedCredits}학점 취득 (${gp.remainingCredits}학점 부족)`,
      detail: `현재 사용자 설정 목표 대비 ${gp.percent}% 진행 중입니다. 남은 학기 수강계획과 재수강(F 과목 외 취득학점 미증가) 영향에 유의하세요.`,
      regulationIds: ['DKU-2-1-1-ARTICLE-47'],
    });
  }

  // 2. 전공 및 교양 이수 현황
  const majorEarned = summary.categoryCredits['전공필수'] + summary.categoryCredits['전공선택'];
  const geEarned = summary.categoryCredits['교양필수'] + summary.categoryCredits['교양선택'];
  const unclassified = summary.categoryCredits['미분류'];
  if (profile.majorTargetCredits !== null || profile.geTargetCredits !== null) {
    const majorOk = profile.majorTargetCredits === null || majorEarned >= profile.majorTargetCredits;
    const geOk = profile.geTargetCredits === null || geEarned >= profile.geTargetCredits;
    items.push({
      id: 'major_ge_balance',
      title: '전공 · 교양 이수 현황',
      status: majorOk && geOk ? '충족' : '미충족',
      summary: `전공 ${majorEarned}학점 / 교양 ${geEarned}학점${unclassified > 0 ? ` (미분류 ${unclassified}학점)` : ''}`,
      detail: `전공 목표(${profile.majorTargetCredits ?? '미설정'}) · 교양 목표(${profile.geTargetCredits ?? '미설정'}) 기준으로 집계했습니다.`,
      regulationIds: ['DKU-2-1-1-ARTICLE-47'],
    });
  } else {
    items.push({
      id: 'major_ge_balance',
      title: '전공 · 교양 이수 현황',
      status: '확인 필요',
      summary: `전공 ${majorEarned}학점 · 교양 ${geEarned}학점${unclassified > 0 ? ` · 미분류 ${unclassified}학점` : ''}`,
      detail:
        '전공·교양 영역별 목표 학점이 미설정 상태입니다. 학과 교육과정표의 전공필수·핵심교양 기준을 확인해 주세요.',
      regulationIds: ['DKU-2-1-1-ARTICLE-47'],
    });
  }

  // 3. 재수강 검토 대상
  if (courses.length === 0) {
    items.push({
      id: 'retake_review',
      title: '재수강 검토 대상 (C+ 이하)',
      status: '확인 필요',
      summary: '등록된 성적 데이터가 없어 판단 보류',
      detail: 'MY 단잇에 확정 성적을 등록하면 학칙 시행세칙 제7조 기준 C+ 이하 재수강 후보를 자동 분석합니다.',
      regulationIds: ['DKU-2-1-2-ARTICLE-7'],
    });
  } else if (summary.retakeCandidates.length === 0) {
    items.push({
      id: 'retake_review',
      title: '재수강 검토 대상 (C+ 이하)',
      status: '해당 없음',
      summary: '현재 확정 성적 중 C+ 이하 과목 없음',
      detail: '모든 확정 과목이 B 이상 또는 P/NP로, 재수강 대상(C+ 이하)이 없습니다.',
      regulationIds: ['DKU-2-1-2-ARTICLE-7'],
    });
  } else {
    const preview = summary.retakeCandidates
      .slice(0, 3)
      .map((c) => `${c.courseName}(${c.grade})`)
      .join(', ');
    items.push({
      id: 'retake_review',
      title: '재수강 검토 대상 (C+ 이하)',
      status: '확인 필요',
      summary: `재수강 후보 ${summary.retakeCandidates.length}과목 (${preview}${summary.retakeCandidates.length > 3 ? ' 외' : ''})`,
      detail:
        '학칙 시행세칙 제7조: C+ 이하 과목은 한 학기 최대 6학점, 최고 성적 A(4.0) 이하로 동일과목 재수강을 검토할 수 있습니다.',
      regulationIds: ['DKU-2-1-2-ARTICLE-7'],
      actionLabel: 'AI 학업 전략 시뮬레이터로 최적 조합 비교',
    });
  }

  // 4. 학점포기 가능 조건
  if (summary.waivedCredits >= 6) {
    items.push({
      id: 'credit_waiver',
      title: '학점포기 가능 조건',
      status: '미충족',
      summary: `기사용 학점포기 ${summary.waivedCredits}학점 (통산 6학점 한도 도달)`,
      detail: '학칙 시행세칙 제7조의3 기준 재학 중 통산 6학점 한도에 도달해 추가 학점포기가 어렵습니다.',
      regulationIds: ['DKU-2-1-2-ARTICLE-7-3'],
    });
  } else if (summary.retakeCandidates.length === 0 && courses.length > 0) {
    items.push({
      id: 'credit_waiver',
      title: '학점포기 가능 조건',
      status: '해당 없음',
      summary: '현재 학점포기를 검토할 C+ 이하 저성적 과목 없음',
      detail: '학점포기는 취득학점이 차감(W 표기)되므로 저성적 과목이 없다면 불필요합니다.',
      regulationIds: ['DKU-2-1-2-ARTICLE-7-3'],
    });
  } else {
    const remainWaiver = Math.max(0, 6 - summary.waivedCredits);
    items.push({
      id: 'credit_waiver',
      title: '학점포기 가능 조건',
      status: '확인 필요',
      summary: `잔여 한도 최대 ${remainWaiver}학점 · 이수학기(4학기 이상) 및 단과대 제한 확인 필요`,
      detail:
        '학칙 시행세칙 제7조의3: 4학기 이상 이수, 통산 6학점 이내, 일부 단과대 및 학사학위취득유예자는 제외됩니다. 취득학점이 차감되므로 졸업학점 여유를 먼저 확인하세요.',
      regulationIds: ['DKU-2-1-2-ARTICLE-7-3'],
    });
  }

  // 5. 학사경고 관련 확인 사항 — 학칙 제27조 (평점 1.5 미만, 2과목 이상 & 6학점 이상 과락, 수강신청 미실시) + 제26조 (제적)
  const warningTerms = evaluateAcademicWarningTerms(courses);
  const triggeredTerms = warningTerms.filter((t) => t.triggered);
  if (warningTerms.length === 0) {
    items.push({
      id: 'academic_warning',
      title: '학사경고 관련 확인 (학칙 제27조)',
      status: '확인 필요',
      summary: '확정된 정규 학기 성적 기록 없음 (판단 보류)',
      detail:
        '학칙 제27조 일반 학부생 기준: ① 해당 학기 평점평균 1.5 미만, ② 2과목 이상 과락 및 동시에 6학점 이상 과락, ③ 재학 중 수강신청 미실시. 의·치·약대는 별도 유급 규정, 수업연한 초과자는 별도 기준을 적용하며 연속 3회(재입학 후 2회) 시 제적(학칙 제26조) 사유입니다.',
      regulationIds: ['DKU-2-1-1-ARTICLE-27', 'DKU-2-1-1-ARTICLE-26'],
    });
  } else if (triggeredTerms.length > 0) {
    const desc = triggeredTerms
      .map((t) => {
        const reasons: string[] = [];
        if (t.triggeredByLowGpa && t.rawTermGpa !== null) {
          reasons.push(`평점 ${roundGpa(t.rawTermGpa).toFixed(2)} (< 1.50)`);
        }
        if (t.triggeredByFails) {
          reasons.push(`과락 ${t.failedCourseCount}과목·${t.failedCredits}학점 (≥ 2과목 & 6학점)`);
        }
        return `${t.academicYear}-${t.semester}(${reasons.join(', ')})`;
      })
      .join(', ');
    items.push({
      id: 'academic_warning',
      title: '학사경고 관련 확인 (학칙 제27조)',
      status: '미충족',
      summary: `학사경고 기준 해당 학기 ${triggeredTerms.length}건 감지: ${desc}`,
      detail:
        '학칙 제27조에 따라 지도교수 상담 및 교수학습개발센터 학습능력진단평가·학습역량강화프로그램 이수가 필요할 수 있으며, 연속 3회(재입학 후 2회) 누적 시 제적(학칙 제26조) 사유가 됩니다. 추후 재수강으로 성적이 대체되더라도 과거 실제 학사경고 이력은 자동 삭제되지 않으므로 포털 학적부에서 공식 이력을 확인하세요.',
      regulationIds: ['DKU-2-1-1-ARTICLE-27', 'DKU-2-1-1-ARTICLE-26'],
    });
  } else {
    // Partial local data must NEVER assert "학사경고 미해당 확정"!
    items.push({
      id: 'academic_warning',
      title: '학사경고 관련 확인 (학칙 제27조)',
      status: '확인 필요',
      summary: `입력된 정규 ${warningTerms.length}개 학기 기준 1.5 미만·2과목/6학점 과락 미감지 (포털 최종 확인 필요)`,
      detail:
        '현재 입력된 성적만으로는 학사경고 조건(평점 1.5 미만 또는 2과목 이상·6학점 이상 과락)이 감지되지 않았습니다. 다만 누락된 과목, 재학 중 수강신청 미실시 여부, 의·치·약대 별도 유급 규정 및 수업연한 초과자 기준은 포털 학적부에서 직접 확인해야 합니다.',
      regulationIds: ['DKU-2-1-1-ARTICLE-27', 'DKU-2-1-1-ARTICLE-26'],
    });
  }

  // 6. 졸업인증 및 필수 요건 (절대 로컬 데이터만으로 확정 금지)
  items.push({
    id: 'graduation_requirements',
    title: '졸업인증 및 필수 요건',
    status: '확인 필요',
    summary: '단국대 포털 졸업자가진단 필수 확인',
    detail:
      '졸업논문·졸업시험·외국어·학과별 필수 교과목 요건은 입학연도와 전공마다 달라 로컬 데이터만으로 판정할 수 없습니다. 공식 포털에서 직접 확인해 주세요.',
    regulationIds: ['DKU-2-1-1-ARTICLE-47'],
  });

  // 7. 놓치고 있는 신청·마감 일정
  const openTasks = tasks.filter((t) => !t.completed);
  const overdue = openTasks.filter((t) => t.dueDate < todayIso);
  const weekLater = new Date(now);
  weekLater.setDate(weekLater.getDate() + 7);
  const weekLaterIso = formatIsoDate(weekLater);
  const urgent = openTasks.filter((t) => t.dueDate >= todayIso && t.dueDate <= weekLaterIso);

  if (overdue.length > 0) {
    items.push({
      id: 'schedule_deadlines',
      title: '놓치고 있는 신청 · 마감 일정',
      status: '미충족',
      summary: `마감 경과 미완료 일정 ${overdue.length}건 (${overdue.slice(0, 2).map((t) => t.title).join(', ')})`,
      detail: '이미 마감일이 지난 미완료 개인 일정이 있습니다. 완료 처리하거나 일정을 재조정하세요.',
      regulationIds: [],
    });
  } else if (urgent.length > 0) {
    items.push({
      id: 'schedule_deadlines',
      title: '놓치고 있는 신청 · 마감 일정',
      status: '확인 필요',
      summary: `7일 이내 임박 일정 ${urgent.length}건 (${urgent.slice(0, 2).map((t) => `${t.title}(${t.dueDate})`).join(', ')})`,
      detail: '곧 마감되는 과제·시험 일정이 있습니다. 공식 학사일정(수강신청·정정·휴복학 기간)도 함께 점검하세요.',
      regulationIds: [],
    });
  } else if (tasks.length === 0) {
    items.push({
      id: 'schedule_deadlines',
      title: '놓치고 있는 신청 · 마감 일정',
      status: '확인 필요',
      summary: '등록된 개인 마감 일정 없음',
      detail: 'MY 단잇 또는 공지 카드에서 마감일을 등록해 두면 임박 일정을 자동으로 점검해 드립니다.',
      regulationIds: [],
    });
  } else {
    items.push({
      id: 'schedule_deadlines',
      title: '놓치고 있는 신청 · 마감 일정',
      status: '충족',
      summary: '마감 경과 및 7일 이내 긴급 미완료 일정 없음',
      detail: `현재 예정된 개인 일정 ${openTasks.length}건이 여유 있게 관리되고 있습니다.`,
      regulationIds: [],
    });
  }

  const counts: Record<HealthCheckStatus, number> = {
    충족: 0,
    미충족: 0,
    '확인 필요': 0,
    '해당 없음': 0,
  };
  for (const it of items) {
    counts[it.status] += 1;
  }

  return {
    generatedAt: now.getTime(),
    hasPersonalCourses: courses.length > 0,
    counts,
    items,
    caveat:
      '본 진단은 브라우저 로컬(MY 단잇)에 사용자가 입력한 성적·일정과 단국대 공식 학칙 근거를 결합한 참고 분석이며, 공식 졸업 판정이나 학적 처리를 대체하지 않습니다.',
  };
}

/**
 * Jointly optimizes (retakeCourses <= 6cr, newCourseCredits <= maxSemesterCredits - retakeCredits)
 * using 0/1 Knapsack DP over retake credit units + exact evaluation of each feasible new-course credit load.
 * Never claims retake-only DP alone is globally optimal when combined with new courses!
 */
export function computeJointOptimalGpaPlan(params: {
  baseRawQP: number;
  baseGpaCredits: number;
  retakeCandidates: PersonalCourseRecord[];
  maxSemesterCredits: number;
  assumedNewGrade: Exclude<LetterGrade, 'P' | 'NP'>;
  isGraduationDeferred?: boolean;
}): {
  retakeCourses: PersonalCourseRecord[];
  retakeCredits: number;
  newCourseCredits: number;
  rawProjectedGpa: number | null;
} {
  const {
    baseRawQP,
    baseGpaCredits,
    retakeCandidates,
    maxSemesterCredits,
    assumedNewGrade,
    isGraduationDeferred = false,
  } = params;

  const assumedNewPt = GRADE_POINTS[assumedNewGrade];
  const maxRetakeCredits = isGraduationDeferred
    ? 0
    : Math.min(RETAKE_MAX_CREDITS_PER_SEMESTER, maxSemesterCredits);
  const maxRetakeUnits = Math.round(maxRetakeCredits * 2);

  // DP[u] = best retake subset of EXACTLY u half-credits maximizing retakeGainQP (tie-break: F earned credits)
  interface RetakeDpNode {
    gainQP: number;
    earnedGain: number;
    courses: PersonalCourseRecord[];
  }
  const dp: Array<RetakeDpNode | null> = Array(maxRetakeUnits + 1).fill(null);
  dp[0] = { gainQP: 0, earnedGain: 0, courses: [] };

  if (maxRetakeUnits > 0) {
    for (const c of retakeCandidates) {
      const uItem = Math.round(c.credits * 2);
      if (uItem <= 0 || uItem > maxRetakeUnits) continue;
      const oldPt = c.grade === 'P' || c.grade === 'NP' ? 0 : GRADE_POINTS[c.grade];
      const gainQP = (RETAKE_MAX_GRADE_POINT - oldPt) * c.credits;
      const earnedGain = c.grade === 'F' ? c.credits : 0;

      for (let u = maxRetakeUnits; u >= uItem; u--) {
        const prev = dp[u - uItem];
        if (!prev) continue;
        const candGain = prev.gainQP + gainQP;
        const candEarned = prev.earnedGain + earnedGain;
        const cur = dp[u];
        if (
          !cur ||
          candGain > cur.gainQP + 1e-9 ||
          (Math.abs(candGain - cur.gainQP) <= 1e-9 && candEarned > cur.earnedGain)
        ) {
          dp[u] = {
            gainQP: candGain,
            earnedGain: candEarned,
            courses: [...prev.courses, c],
          };
        }
      }
    }
  }

  let best: {
    retakeCourses: PersonalCourseRecord[];
    retakeCredits: number;
    newCourseCredits: number;
    rawProjectedGpa: number | null;
    earnedGain: number;
  } = {
    retakeCourses: [],
    retakeCredits: 0,
    newCourseCredits: 0,
    rawProjectedGpa: baseGpaCredits > 0 ? baseRawQP / baseGpaCredits : null,
    earnedGain: 0,
  };

  // Joint search over every achievable retake credit load (u/2) AND feasible newCourseCredits (0 .. maxSemesterCredits - retakeCr)
  for (let u = 0; u <= maxRetakeUnits; u++) {
    const node = dp[u];
    if (!node) continue;
    const retakeCr = u / 2;
    const maxNewCr = Math.max(0, Math.floor(maxSemesterCredits - retakeCr));

    // Evaluate both 0 new credits and full maxNewCr (monotonic in newCourseCredits for GPA!)
    const candidateNewLoads = maxNewCr > 0 ? [0, maxNewCr] : [0];
    for (const newCr of candidateNewLoads) {
      if (retakeCr === 0 && newCr === 0 && baseGpaCredits === 0) continue;
      const nextGpaCr = baseGpaCredits + newCr;
      const rawNextGpa =
        nextGpaCr > 0 ? (baseRawQP + node.gainQP + assumedNewPt * newCr) / nextGpaCr : null;
      const newEarned = assumedNewGrade === 'F' ? 0 : newCr;
      const totalEarnedGain = node.earnedGain + newEarned;

      if (rawNextGpa === null) continue;
      if (
        best.rawProjectedGpa === null ||
        rawNextGpa > best.rawProjectedGpa + 1e-9 ||
        (Math.abs(rawNextGpa - best.rawProjectedGpa) <= 1e-9 && totalEarnedGain > best.earnedGain)
      ) {
        best = {
          retakeCourses: node.courses,
          retakeCredits: retakeCr,
          newCourseCredits: newCr,
          rawProjectedGpa: rawNextGpa,
          earnedGain: totalEarnedGain,
        };
      }
    }
  }

  return {
    retakeCourses: best.retakeCourses,
    retakeCredits: best.retakeCredits,
    newCourseCredits: best.newCourseCredits,
    rawProjectedGpa: best.rawProjectedGpa,
  };
}

/**
 * Core Feature 2: AI 학업 전략 시뮬레이터 (Academic Strategy Simulator)
 * - Grounded in 학칙 시행세칙 제4조 (일반 19학점 상한, 4.0+/이월 +3학점 예외) & 제7조 (재수강 6학점·A 상한).
 * - Uses RAW unrounded quality points and checks target achievability BEFORE rounding.
 * - Handles F assumed grade (0 earned credit gain), 0 new credits, and graduation deferral exception.
 */
export function simulateAcademicStrategies(params: {
  courses: PersonalCourseRecord[];
  profile: PersonalAcademicProfile;
  maxSemesterCredits?: number;
  assumedNewGrade?: Exclude<LetterGrade, 'P' | 'NP'>;
  customTargetGpa?: number | null;
  isGraduationDeferred?: boolean;
}): StudyStrategyReport {
  const { courses, profile } = params;
  const userMaxSemesterCredits = Math.max(
    1,
    Math.min(24, params.maxSemesterCredits ?? OFFICIAL_GENERAL_SEMESTER_CREDIT_LIMIT)
  );
  const assumedNewGrade: Exclude<LetterGrade, 'P' | 'NP'> = params.assumedNewGrade ?? 'A';
  const assumedNewPt = GRADE_POINTS[assumedNewGrade];
  const isGraduationDeferred = Boolean(params.isGraduationDeferred);

  const summary = computePersonalAcademicSummary(courses, profile);
  const dpReport = computeDeterministicRetakeStrategy(courses, profile);

  const baseGpa = summary.cumulativeGpa;
  const baseRawQP = summary.rawTotalQualityPoints;
  const baseGpaCr = summary.gpaCredits;
  const baseEarned = summary.earnedCredits;
  const targetGrad = profile.graduationTargetCredits;

  const projectOutcome = (retakes: PersonalCourseRecord[], newCredits: number) => {
    const effectiveRetakes = isGraduationDeferred ? [] : retakes;
    const retakeCr = effectiveRetakes.reduce((s, c) => s + c.credits, 0);
    const retakeGainQP = effectiveRetakes.reduce((s, c) => {
      const oldPt = c.grade === 'P' || c.grade === 'NP' ? 0 : GRADE_POINTS[c.grade];
      return s + (RETAKE_MAX_GRADE_POINT - oldPt) * c.credits;
    }, 0);
    const retakeEarnedGain = effectiveRetakes
      .filter((c) => c.grade === 'F')
      .reduce((s, c) => s + c.credits, 0);

    // P0-2: F assumed grade yields ZERO earned credits!
    const newEarnedGain = assumedNewGrade === 'F' ? 0 : newCredits;

    const nextQP = baseRawQP + retakeGainQP + assumedNewPt * newCredits;
    const nextGpaCr = baseGpaCr + newCredits;
    const projectedGpa = nextGpaCr > 0 ? roundGpa(nextQP / nextGpaCr) : null;
    const deltaGpa =
      projectedGpa !== null && baseGpa !== null ? roundGpa(projectedGpa - baseGpa) : null;
    const earnedCreditsGain = retakeEarnedGain + newEarnedGain;
    const projectedEarnedCredits = baseEarned + earnedCreditsGain;
    const remainingGradCredits =
      targetGrad !== null ? Math.max(0, targetGrad - projectedEarnedCredits) : null;

    return {
      retakeCourses: effectiveRetakes,
      retakeCredits: retakeCr,
      newCourseCredits: newCredits,
      totalLoadCredits: retakeCr + newCredits,
      projectedGpa,
      deltaGpa,
      projectedEarnedCredits,
      earnedCreditsGain,
      remainingGradCredits,
    };
  };

  const strategies: StudyStrategyOption[] = [];

  // Strategy 1: 평점 최대화 (Joint optimal retake + new credits)
  const jointBest = computeJointOptimalGpaPlan({
    baseRawQP,
    baseGpaCredits: baseGpaCr,
    retakeCandidates: summary.retakeCandidates,
    maxSemesterCredits: userMaxSemesterCredits,
    assumedNewGrade,
    isGraduationDeferred,
  });
  const s1 = projectOutcome(jointBest.retakeCourses, jointBest.newCourseCredits);
  strategies.push({
    id: 'max_gpa',
    title: '평점 최대화 전략',
    tagline: isGraduationDeferred
      ? `졸업유예 상태(재수강 불가) · 신규 ${s1.newCourseCredits}학점`
      : `재수강 ${s1.retakeCredits}학점 + 신규 ${s1.newCourseCredits}학점 (총 ${s1.totalLoadCredits}학점)`,
    ...s1,
    appliedRegulations: ['DKU-2-1-2-ARTICLE-4', 'DKU-2-1-2-ARTICLE-7'],
    assumptions: [
      `사용자 설정 수강학점 상한 ${userMaxSemesterCredits}학점 (공식 일반 상한 19학점 기준과 구분)`,
      `재수강 상한 A(4.0), 신규 과목 평균 ${assumedNewGrade}(${assumedNewPt.toFixed(1)}) 가정 · 신규+재수강 결합 탐색`,
    ],
    pros: ['신규 수강과 재수강 조합 전체 중 원시 평점합계 기준 최고 예상 평점 도출'],
    cons: [
      s1.newCourseCredits === 0
        ? '신규 수강 0학점으로 구성되어 일반 학기 최소 수강학점(최종학기 예외 포함) 여부를 확인해야 함'
        : '취득학점 증가 속도가 졸업학점 우선 전략보다 완만할 수 있음',
    ],
  });

  // Strategy 2: 졸업학점 충족 우선 (F retakes + max new credits up to userMaxSemesterCredits)
  const fRetakes: PersonalCourseRecord[] = [];
  let fCr = 0;
  if (!isGraduationDeferred) {
    for (const imp of dpReport.individualImpacts) {
      if (
        imp.course.grade === 'F' &&
        fCr + imp.course.credits <= Math.min(RETAKE_MAX_CREDITS_PER_SEMESTER, userMaxSemesterCredits)
      ) {
        fRetakes.push(imp.course);
        fCr += imp.course.credits;
      }
    }
  }
  const s2NewCr = Math.max(0, userMaxSemesterCredits - fCr);
  const s2 = projectOutcome(fRetakes, s2NewCr);
  strategies.push({
    id: 'max_credits',
    title: '졸업학점 충족 우선 전략',
    tagline:
      s2.retakeCredits > 0
        ? `F 재수강 ${s2.retakeCredits}학점 + 신규 ${s2.newCourseCredits}학점 (취득 +${s2.earnedCreditsGain}학점)`
        : `신규 과목 ${s2.newCourseCredits}학점 이수 (취득 +${s2.earnedCreditsGain}학점)`,
    ...s2,
    appliedRegulations: ['DKU-2-1-1-ARTICLE-47', 'DKU-2-1-2-ARTICLE-4'],
    assumptions: [
      `신규 과목 평균 ${assumedNewGrade}(${assumedNewPt.toFixed(1)}) 가정${assumedNewGrade === 'F' ? ' (F 예상 시 취득학점 증가 0)' : ''}`,
      '취득학점이 순증가하는 신규 과목과 F 재수강에 학점을 집중',
    ],
    pros: [`한 학기에 취득학점을 최대 +${s2.earnedCreditsGain}학점 확보`, '초과학기 위험 최소화'],
    cons: ['기존 C+~D 과목의 평점 회복은 다음 학기로 이연됨'],
  });

  // Strategy 3: 수강 부담 최소화 (Compact <= 12cr)
  const minLoadCap = Math.min(12, userMaxSemesterCredits);
  const topOneRetake =
    !isGraduationDeferred && dpReport.individualImpacts[0]
      ? [dpReport.individualImpacts[0].course]
      : [];
  const topOneCr = topOneRetake.reduce((s, c) => s + c.credits, 0);
  const s3Retakes = topOneCr <= minLoadCap ? topOneRetake : [];
  const s3RetakeCr = s3Retakes.reduce((s, c) => s + c.credits, 0);
  const s3NewCr = Math.max(0, minLoadCap - s3RetakeCr);
  const s3 = projectOutcome(s3Retakes, s3NewCr);
  strategies.push({
    id: 'min_load',
    title: '수강 부담 최소화 전략',
    tagline: `총 ${s3.totalLoadCredits}학점 (재수강 ${s3.retakeCredits} + 신규 ${s3.newCourseCredits})`,
    ...s3,
    appliedRegulations: ['DKU-2-1-2-ARTICLE-4', 'DKU-2-1-2-ARTICLE-7'],
    assumptions: [
      `총 수강학점을 ${minLoadCap}학점으로 축소해 취업·자격증·시험 집중 여유 확보`,
      '장학금 수혜 최소 이수학점(별도 기준) 및 최종학기 최소 수강 기준은 별도 확인 필요',
    ],
    pros: ['과목 수 축소로 고성적 달성 및 학습 집중도 향상'],
    cons: ['취득학점 증가 폭이 작아 잔여 졸업학점이 많으면 추가 학기 계획 필요'],
  });

  // Strategy 4: 신규 수강과 재수강 균형 (<= 15cr)
  const balancedCap = Math.min(15, userMaxSemesterCredits);
  const s4Retakes = topOneCr <= Math.min(RETAKE_MAX_CREDITS_PER_SEMESTER, balancedCap) ? topOneRetake : [];
  const s4RetakeCr = s4Retakes.reduce((s, c) => s + c.credits, 0);
  const s4NewCr = Math.max(0, balancedCap - s4RetakeCr);
  const s4 = projectOutcome(s4Retakes, s4NewCr);
  strategies.push({
    id: 'balanced',
    title: '신규 수강 · 재수강 균형 전략',
    tagline: `핵심 재수강 ${s4.retakeCredits}학점 + 신규 ${s4.newCourseCredits}학점 (총 ${s4.totalLoadCredits}학점)`,
    ...s4,
    appliedRegulations: ['DKU-2-1-2-ARTICLE-4', 'DKU-2-1-2-ARTICLE-7'],
    assumptions: [
      '가장 ΔGPA 효과가 큰 1과목만 재수강하고 나머지를 신규 학점으로 배분',
      `신규 과목 평균 ${assumedNewGrade}(${assumedNewPt.toFixed(1)}) 가정`,
    ],
    pros: ['평점 개선과 졸업학점 진도를 균형 있게 병행'],
    cons: ['재수강 후보가 많으면 평점 회복이 여러 학기에 분산됨'],
  });

  // Strategy 5: 사용자 지정 목표 (unrounded achievability check!)
  const effectiveTarget = params.customTargetGpa ?? profile.targetGpa;
  if (effectiveTarget !== null && effectiveTarget !== undefined && effectiveTarget > 0) {
    const dpRetakes = isGraduationDeferred
      ? []
      : (dpReport.bestSemesterCombination?.selectedCourses ?? []).filter(
          (c) => c.credits <= userMaxSemesterCredits
        );
    const dpRetakeCr = dpRetakes.reduce((s, c) => s + c.credits, 0);
    const availNewCr = Math.max(0, userMaxSemesterCredits - dpRetakeCr);
    const retakeGainQP = dpRetakes.reduce((s, c) => {
      const oldPt = c.grade === 'P' || c.grade === 'NP' ? 0 : GRADE_POINTS[c.grade];
      return s + (RETAKE_MAX_GRADE_POINT - oldPt) * c.credits;
    }, 0);

    let tagline: string;
    let achievable = false;
    let detailMsg: string;
    if (effectiveTarget > 4.5 + 1e-9) {
      tagline = `목표 평점 ${effectiveTarget.toFixed(2)}은 4.50 만점 초과로 달성 불가`;
      detailMsg = '단국대학교 성적 평점 만점은 4.50입니다. 4.50 이하의 목표 평점을 입력해 주세요.';
    } else if (availNewCr === 0) {
      const rawAfter = baseGpaCr > 0 ? (baseRawQP + retakeGainQP) / baseGpaCr : 0;
      achievable = rawAfter >= effectiveTarget - 1e-9;
      tagline = achievable
        ? `신규 0학점 + 재수강 ${dpRetakeCr}학점만으로 목표 달성 가능 (예상 ${roundGpa(rawAfter).toFixed(2)})`
        : `신규 0학점 + 재수강 ${dpRetakeCr}학점만으로 목표 미달 (예상 ${roundGpa(rawAfter).toFixed(2)} < ${effectiveTarget.toFixed(2)})`;
      detailMsg = tagline;
    } else {
      // Unrounded achievability check BEFORE rounding!
      const rawNeededQP = effectiveTarget * (baseGpaCr + availNewCr) - (baseRawQP + retakeGainQP);
      const rawRequiredGpa = rawNeededQP / availNewCr;
      achievable = rawRequiredGpa <= 4.5 + 1e-9;
      if (rawRequiredGpa <= 0) {
        tagline = `재수강 ${dpRetakeCr}학점 반영 시 이미 목표 ${effectiveTarget.toFixed(2)} 구간 도달`;
        detailMsg = tagline;
      } else if (achievable) {
        tagline = `재수강 ${dpRetakeCr}학점 + 신규 ${availNewCr}학점 평균 ${roundGpa(rawRequiredGpa).toFixed(2)} 필요`;
        detailMsg = `원시 평점합계 기준 신규 ${availNewCr}학점에서 평균 ${rawRequiredGpa.toFixed(3)} (표시 ${roundGpa(rawRequiredGpa).toFixed(2)}) 이상 취득 시 달성 가능합니다.`;
      } else {
        tagline = `단일 학기 달성 불가 (필요 평균 ${rawRequiredGpa.toFixed(2)} > 4.50)`;
        detailMsg = `반올림 전 원시 계산 기준 신규 ${availNewCr}학점에서 평균 ${rawRequiredGpa.toFixed(3)}이 필요해 4.50 만점을 초과합니다. 다학기 분산이나 학점포기를 함께 검토하세요.`;
      }
    }

    const s5 = projectOutcome(dpRetakes, availNewCr);
    strategies.push({
      id: 'custom_target',
      title: `목표 평점 ${effectiveTarget.toFixed(2)} 달성 전략`,
      tagline,
      ...s5,
      appliedRegulations: ['DKU-2-1-2-ARTICLE-4', 'DKU-2-1-2-ARTICLE-7', 'DKU-2-1-2-ARTICLE-7-3'],
      assumptions: [detailMsg],
      pros: ['반올림 전 원시 평점합계로 목표 달성 가능 여부를 정확히 판정'],
      cons: achievable
        ? ['실제 개설 과목 및 수강신청 결과에 따라 조정 필요']
        : ['1학기만으로 목표 달성이 불가능해 다학기 분산 또는 학점포기 병행 필요'],
    });
  }

  return {
    baseGpa,
    baseEarnedCredits: baseEarned,
    baseGpaCredits: baseGpaCr,
    userMaxSemesterCredits,
    officialGeneralLimitCredits: OFFICIAL_GENERAL_SEMESTER_CREDIT_LIMIT,
    isGraduationDeferred,
    assumedNewGrade,
    strategies,
    officialCaveats: [
      `학칙 시행세칙 제4조: 일반 학기당 수강학점은 19학점 이내이며, 직전학기 평점 4.0 이상 또는 학점 이월 학생은 각 3학점 추가 가능(과락자·의치약대 제외), 일부 학과는 21학점 예외가 적용됩니다.`,
      `현재 시뮬레이션은 사용자 입력 상한(${userMaxSemesterCredits}학점) 기준이며, 본인의 실제 수강 가능 학점은 포털 수강신청 화면에서 확인해야 합니다.`,
      '학칙 시행세칙 제7조: 재수강은 한 학기 최대 6학점·최고 성적 A(4.0) 이하이며, 학사학위취득유예 상태에서는 재수강과 학점포기 모두 불가합니다.',
    ],
  };
}

/**
 * Core Feature 3: AI 학사행정 해결 플랜 (Academic Admin Resolution Plan)
 * Action-first conclusion + NO hardcoded past dates!
 */
export function buildAcademicAdminPlan(params: {
  query: string;
  courses: PersonalCourseRecord[];
  profile: PersonalAcademicProfile;
}): AcademicAdminResolutionPlan | null {
  const q = params.query.trim();
  const summary = computePersonalAcademicSummary(params.courses, params.profile);

  const situationPrefix =
    params.courses.length > 0
      ? `현재 MY 단잇 기준 확정 평점 ${summary.cumulativeGpa !== null ? summary.cumulativeGpa.toFixed(2) : '산정 불가'}, 취득 ${summary.earnedCredits}학점, C+ 이하 재수강 후보 ${summary.retakeCandidates.length}과목입니다.`
      : '현재 MY 단잇에 등록된 개인 성적은 없으며, 단국대 공식 학칙 기준으로 맞춤 해결 절차를 안내합니다.';

  if (/학사\s*경고|제적\s*걱정|평점\s*1\.5/.test(q)) {
    return {
      topic: 'academic_warning',
      title: '학사경고 예방 및 성적 회복 해결 플랜',
      conclusion:
        '일반 학부생 학사경고 기준은 해당 학기 평점 1.5 미만 또는 2과목 이상·6학점 이상 과락입니다. 먼저 포털 학적부에서 누적 경고 횟수를 확인하고, 다음 학기 수강 부담 축소와 필수 상담·학습역량강화프로그램 이수를 준비하세요.',
      situationAnalysis: situationPrefix,
      regulationIds: ['DKU-2-1-1-ARTICLE-27', 'DKU-2-1-1-ARTICLE-26', 'DKU-2-1-2-ARTICLE-7'],
      applicableConditions: [
        '학칙 제27조: ① 해당 학기 평점평균 1.5 미만, ② 2과목 이상 과락 및 동시에 6학점 이상 과락, ③ 재학 중 수강신청 미실시 (의·치·약대 별도 유급 규정, 수업연한 초과자 별도 기준).',
        '학칙 제26조: 재학 중 연속 3회 학사경고(학사경고 제적자 재입학 후 2회) 시 제적 사유.',
        '학사경고 시 지도교수 상담 및 교수학습개발센터 학습능력진단평가·프로그램 이수 필수(미이행 시 다음 학기 수강신청 제한 가능).',
      ],
      optionComparison: [
        {
          option: '수강 부담 축소 + 핵심 재수강',
          benefit: '과목 수 축소로 평점 1.5 이상 및 과락 방지 확보',
          risk: '취득학점 증가 속도 완만 (과거 학사경고 이력은 재수강으로 자동 삭제되지 않음)',
        },
        {
          option: '일반휴학 후 재정비',
          benefit: '학업 여건이 안 될 때 추가 학사경고 누적 방지',
          risk: '졸업 시점 1학기 이상 순연',
        },
      ],
      requiredDocuments: [
        '포털 학적·성적 조회 내역',
        '지도교수 상담 결과 등록 및 교수학습개발센터 진단평가 신청',
      ],
      departmentContact: '단국대학교 교무처 학사팀 · 교수학습개발센터 · 소속 학과 사무실',
      suggestedSchedulePrompt:
        '단국대 공식 학사일정에서 다음 학기 수강신청·상담 기한을 확인한 뒤, 채팅창에 "YYYY-MM-DD 수강신청 마감 일정 등록해줘"처럼 입력해 개인 일정으로 관리할 수 있습니다.',
    };
  }

  if (/졸업\s*유예|초과\s*학기/.test(q) && /고민|플랜|해결|전략|계획|어떻게/.test(q)) {
    return {
      topic: 'graduation_deferral',
      title: '졸업유예 · 초과학기 · 재수강 의사결정 플랜',
      conclusion:
        '학사학위취득유예 상태에서는 재수강과 학점포기 모두 불가합니다. 평점 개선이 필요하다면 유예 전 마지막 학기에 재수강을 먼저 완료한 뒤 유예를 신청해야 합니다.',
      situationAnalysis: situationPrefix,
      regulationIds: ['DKU-2-1-2-ARTICLE-53-2', 'DKU-2-1-2-ARTICLE-7', 'DKU-2-1-2-ARTICLE-7-3'],
      applicableConditions: [
        '학사학위취득유예 상태에서는 재수강과 학점포기 모두 불가합니다.',
        '졸업요건을 모두 충족한 상태에서 신청 가능하며, 미수강 유예와 수강 유예에 따라 등록금 기준이 달라집니다.',
      ],
      optionComparison: [
        {
          option: '졸업 전 마지막 학기 재수강 완료',
          benefit: '유예 전 평점 개선 가능',
          risk: '학기당 재수강 6학점 한도 준수 필요',
        },
        {
          option: '학사학위취득유예 신청',
          benefit: '재학생 신분(도서관·취업지원 등) 유지하며 취업 준비',
          risk: '유예 중 재수강·학점포기 불가, 소정의 등록금 발생 가능',
        },
      ],
      requiredDocuments: ['포털 졸업자가진단 결과 확인', '학사학위취득유예 신청서(웹정보시스템 온라인 신청)'],
      departmentContact: '교무처 학사팀 / 소속 단과대학 교학행정팀',
      suggestedSchedulePrompt:
        '단국대 포털 학사공지에서 이번 학기 학사학위취득유예 신청 마감일을 확인하신 뒤, 채팅창에서 해당 날짜로 개인 일정을 등록해 두세요.',
    };
  }

  if (/휴학.*복학|휴학.*플랜|휴학.*해결/.test(q)) {
    return {
      topic: 'leave_return',
      title: '휴학 · 복학 학사행정 해결 플랜',
      conclusion:
        '일반휴학은 포털 온라인으로 신청하되 통산 기간·횟수 제한을 확인해야 하며, 군입대·질병 등 특별휴학은 증빙서류를 준비해 일반휴학 기간 차감을 피할 수 있습니다.',
      situationAnalysis: situationPrefix,
      regulationIds: ['DKU-2-1-1-ARTICLE-22', 'DKU-2-1-1-ARTICLE-24'],
      applicableConditions: [
        '일반휴학은 통산 기간·횟수 제한이 있으며, 신입생 첫 학기 일반휴학 제한 등 예외 규정을 확인해야 합니다.',
        '군입대·질병·창업 등 특별휴학은 별도 증빙서류 제출이 필요합니다.',
      ],
      optionComparison: [
        {
          option: '일반휴학',
          benefit: '포털 온라인 신청으로 간편 처리',
          risk: '통산 휴학 횟수/기간 차감',
        },
        {
          option: '특별휴학(군·질병 등)',
          benefit: '일반휴학 기간에 미산입(규정 요건 충족 시)',
          risk: '입영통지서·진단서 등 공식 증빙 필수',
        },
      ],
      requiredDocuments: ['포털 온라인 휴학/복학 신청', '군입대: 입영통지서 / 전역증(복학 시)', '질병: 의료기관 진단서'],
      departmentContact: '소속 단과대학 교학행정팀 및 교무처 학사팀',
      suggestedSchedulePrompt:
        '단국대 공식 학사일정에서 휴학·복학 신청 기간을 확인하신 뒤, 채팅창에 원하시는 마감일을 입력해 개인 일정으로 등록할 수 있습니다.',
    };
  }

  return null;
}
