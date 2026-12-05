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
import {
  calculateRequiredGradeFromRawQP,
  computePersonalAcademicSummary,
} from './academicMetrics';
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
  maxSemesterCredits: number;
  assumedNewGrade: Exclude<LetterGrade, 'P' | 'NP'>;
  strategies: StudyStrategyOption[];
  officialCaveats: string[];
}

export interface AcademicAdminResolutionPlan {
  topic: 'academic_warning' | 'leave_return' | 'graduation_deferral' | 'retake_vs_waiver';
  title: string;
  situationAnalysis: string;
  regulationIds: string[];
  applicableConditions: string[];
  optionComparison: Array<{ option: string; benefit: string; risk: string }>;
  requiredDocuments: string[];
  departmentContact: string;
  suggestedSchedulePrompt: string;
}

function formatIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Core Feature 1: 나의 학사 건강진단 (Academic Health Check)
 * Strictly classifies each item into 충족 / 미충족 / 확인 필요 / 해당 없음.
 * Never fabricates missing graduation criteria or asserts official graduation eligibility.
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
      detail: `현재 사용자 설정 목표 대비 ${gp.percent}% 진행 중입니다. 남은 학기 수강계획과 재수강(F 과목 외 학점 미증가) 영향에 유의하세요.`,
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
        '학칙 시행세칙 제7조에 따라 C+ 이하 과목은 한 학기 최대 6학점, 최고 성적 A(4.0) 이하로 동일과목 재수강을 검토할 수 있습니다.',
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

  // 5. 학사경고 관련 확인 사항 (정규 학기 평점 1.75 미만 여부)
  const confirmedRegularTerms = summary.semesterSummaries.filter(
    (s) => (s.semester === '1학기' || s.semester === '2학기') && s.semesterGpa !== null
  );
  if (confirmedRegularTerms.length === 0) {
    items.push({
      id: 'academic_warning',
      title: '학사경고 관련 확인',
      status: '확인 필요',
      summary: '확정된 정규 학기 평점 기록 없음',
      detail: '정규 학기 성적이 등록되면 학사경고 기준(학기 평점 1.75 미만) 해당 여부를 점검해 드립니다.',
      regulationIds: ['DKU-2-1-2-ARTICLE-8', 'DKU-2-1-1-ARTICLE-43'],
    });
  } else {
    const lowTerms = confirmedRegularTerms.filter((t) => (t.semesterGpa ?? 4.5) < 1.75);
    if (lowTerms.length > 0) {
      items.push({
        id: 'academic_warning',
        title: '학사경고 관련 확인',
        status: '미충족',
        summary: `평점 1.75 미만 학기 ${lowTerms.length}건 감지 (${lowTerms.map((t) => `${t.academicYear}-${t.semester} ${t.semesterGpa?.toFixed(2)}`).join(', ')})`,
        detail:
          '정규 학기 평점이 1.75 미만인 경우 학사경고 대상이 될 수 있으며 누적 횟수에 따라 제적 사유가 됩니다. 공식 포털 학적부 및 교무처 안내를 즉시 확인하세요.',
        regulationIds: ['DKU-2-1-2-ARTICLE-8', 'DKU-2-1-1-ARTICLE-43'],
      });
    } else {
      items.push({
        id: 'academic_warning',
        title: '학사경고 관련 확인',
        status: '충족',
        summary: `기록된 정규 ${confirmedRegularTerms.length}개 학기 모두 평점 1.75 이상`,
        detail: '입력된 확정 정규 학기 기준 학사경고 위험 구간(1.75 미만)은 감지되지 않았습니다.',
        regulationIds: ['DKU-2-1-2-ARTICLE-8'],
      });
    }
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
      detail: 'MY 단잇 또는 챗봇에서 과제·시험·학사신청 마감일을 등록해 두면 임박 일정을 자동으로 점검해 드립니다.',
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
      '본 진단은 브라우저 로컬(MY 단잇)에 사용자가 입력한 성적·일정과 공식 학칙 근거를 결합한 참고 분석이며, 공식 졸업 판정이나 학적 처리를 대체하지 않습니다.',
  };
}

/**
 * Core Feature 2: AI 학업 전략 시뮬레이터 (Academic Strategy Simulator)
 * Reuses 0/1 Knapsack DP retake optimization + RAW unrounded quality points.
 * Accounts for TOTAL semester credit load = retakeCredits + newCourseCredits <= maxSemesterCredits.
 */
export function simulateAcademicStrategies(params: {
  courses: PersonalCourseRecord[];
  profile: PersonalAcademicProfile;
  maxSemesterCredits?: number;
  assumedNewGrade?: Exclude<LetterGrade, 'P' | 'NP'>;
  customTargetGpa?: number | null;
}): StudyStrategyReport {
  const { courses, profile } = params;
  const maxSemesterCredits = Math.max(6, Math.min(24, params.maxSemesterCredits ?? 18));
  const assumedNewGrade: Exclude<LetterGrade, 'P' | 'NP'> = params.assumedNewGrade ?? 'A';
  const assumedNewPt = GRADE_POINTS[assumedNewGrade];

  const summary = computePersonalAcademicSummary(courses, profile);
  const dpReport = computeDeterministicRetakeStrategy(courses, profile);

  const baseGpa = summary.cumulativeGpa;
  const baseRawQP = summary.rawTotalQualityPoints;
  const baseGpaCr = summary.gpaCredits;
  const baseEarned = summary.earnedCredits;
  const targetGrad = profile.graduationTargetCredits;

  const projectOutcome = (retakes: PersonalCourseRecord[], newCredits: number) => {
    const retakeCr = retakes.reduce((s, c) => s + c.credits, 0);
    // Retake replaces old grade point with A(4.0); GPA denominator does NOT grow for retakes
    const retakeGainQP = retakes.reduce((s, c) => {
      const oldPt = c.grade === 'P' || c.grade === 'NP' ? 0 : GRADE_POINTS[c.grade];
      return s + (RETAKE_MAX_GRADE_POINT - oldPt) * c.credits;
    }, 0);
    // Only F retakes add earned credits (C+/C/D+/D were already earned)
    const retakeEarnedGain = retakes
      .filter((c) => c.grade === 'F')
      .reduce((s, c) => s + c.credits, 0);

    const nextQP = baseRawQP + retakeGainQP + assumedNewPt * newCredits;
    const nextGpaCr = baseGpaCr + newCredits;
    const projectedGpa = nextGpaCr > 0 ? roundGpa(nextQP / nextGpaCr) : null;
    const deltaGpa =
      projectedGpa !== null && baseGpa !== null ? roundGpa(projectedGpa - baseGpa) : null;
    const earnedCreditsGain = retakeEarnedGain + newCredits;
    const projectedEarnedCredits = baseEarned + earnedCreditsGain;
    const remainingGradCredits =
      targetGrad !== null ? Math.max(0, targetGrad - projectedEarnedCredits) : null;

    return {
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

  // Strategy 1: 평점 최대화 (Best DP retake <= 6cr + remaining new credits)
  const bestRetakes = dpReport.bestSemesterCombination?.selectedCourses ?? [];
  const bestRetakeCr = bestRetakes.reduce((s, c) => s + c.credits, 0);
  const s1NewCr = Math.max(0, maxSemesterCredits - bestRetakeCr);
  const s1 = projectOutcome(bestRetakes, s1NewCr);
  strategies.push({
    id: 'max_gpa',
    title: '평점 최대화 전략',
    tagline:
      bestRetakes.length > 0
        ? `DP 최적 재수강 ${bestRetakeCr}학점 + 신규 ${s1NewCr}학점 (총 ${s1.totalLoadCredits}학점)`
        : `재수강 대상 없음 · 신규 ${s1NewCr}학점 집중`,
    retakeCourses: bestRetakes,
    ...s1,
    appliedRegulations: ['DKU-2-1-2-ARTICLE-7', 'DKU-2-1-2-ARTICLE-5'],
    assumptions: [
      `재수강 과목은 학칙 시행세칙 제7조 상한 A(4.0), 신규 과목은 평균 ${assumedNewGrade}(${assumedNewPt.toFixed(1)}) 가정`,
      `전체 수강학점 상한 ${maxSemesterCredits}학점(재수강 포함) 적용`,
    ],
    pros: ['원시 평점합계 기준 누적 평점 상승 폭이 가장 큼', '한 학기 재수강 6학점 한도를 최적 효율로 활용'],
    cons: [
      bestRetakes.some((c) => c.grade !== 'F')
        ? 'F 이외 재수강 과목은 취득학점이 추가로 늘어나지 않아 졸업학점 확보 속도가 다소 느려질 수 있음'
        : '수강 부담이 최대 학점에 가까움',
    ],
  });

  // Strategy 2: 졸업학점 충족 우선 (F retakes only + maximize new credits)
  const fRetakes: PersonalCourseRecord[] = [];
  let fCr = 0;
  for (const imp of dpReport.individualImpacts) {
    if (imp.course.grade === 'F' && fCr + imp.course.credits <= RETAKE_MAX_CREDITS_PER_SEMESTER) {
      fRetakes.push(imp.course);
      fCr += imp.course.credits;
    }
  }
  const s2NewCr = Math.max(0, maxSemesterCredits - fCr);
  const s2 = projectOutcome(fRetakes, s2NewCr);
  strategies.push({
    id: 'max_credits',
    title: '졸업학점 충족 우선 전략',
    tagline:
      fCr > 0
        ? `F 재수강 ${fCr}학점 + 신규 ${s2NewCr}학점 (취득 +${s2.earnedCreditsGain}학점)`
        : `신규 과목 ${s2NewCr}학점 전량 이수 (취득 +${s2.earnedCreditsGain}학점)`,
    retakeCourses: fRetakes,
    ...s2,
    appliedRegulations: ['DKU-2-1-1-ARTICLE-47', 'DKU-2-1-2-ARTICLE-5'],
    assumptions: [
      `신규 과목 평균 ${assumedNewGrade}(${assumedNewPt.toFixed(1)}) 취득 가정`,
      'C+~D 과목 재수강을 미루고 취득학점이 순증가하는 신규 과목·F 재수강에 집중',
    ],
    pros: [`한 학기에 취득학점을 최대 +${s2.earnedCreditsGain}학점 확보`, '초과학기 위험 최소화'],
    cons: ['기존 C+/D 과목의 평점 회복 효과는 다음 학기로 이연됨'],
  });

  // Strategy 3: 수강 부담 최소화 (Compact <= 12cr)
  const minLoadCap = Math.min(12, maxSemesterCredits);
  const topOneRetake = dpReport.individualImpacts[0]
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
    tagline: `총 ${s3.totalLoadCredits}학점 (재수강 ${s3RetakeCr} + 신규 ${s3NewCr})`,
    retakeCourses: s3Retakes,
    ...s3,
    appliedRegulations: ['DKU-2-1-2-ARTICLE-7'],
    assumptions: [
      `총 수강학점을 ${minLoadCap}학점으로 제한해 시험·과제·취업 준비 병행 여유 확보`,
      `신규 과목 평균 ${assumedNewGrade}(${assumedNewPt.toFixed(1)}) 가정`,
    ],
    pros: ['과목 수가 적어 높은 성적 달성 및 취업·자격증 병행에 유리', '과부하로 인한 성적 하락 위험 감소'],
    cons: ['취득학점 증가 폭이 작아 잔여 졸업학점이 많다면 추가 학기 계획을 함께 세워야 함'],
  });

  // Strategy 4: 신규 수강과 재수강 균형 (1 key retake + balanced new courses up to 15cr)
  const balancedCap = Math.min(15, maxSemesterCredits);
  const s4Retakes = topOneCr <= RETAKE_MAX_CREDITS_PER_SEMESTER ? topOneRetake : [];
  const s4RetakeCr = s4Retakes.reduce((s, c) => s + c.credits, 0);
  const s4NewCr = Math.max(0, balancedCap - s4RetakeCr);
  const s4 = projectOutcome(s4Retakes, s4NewCr);
  strategies.push({
    id: 'balanced',
    title: '신규 수강 · 재수강 균형 전략',
    tagline: `핵심 재수강 ${s4RetakeCr}학점 + 신규 ${s4NewCr}학점 (총 ${s4.totalLoadCredits}학점)`,
    retakeCourses: s4Retakes,
    ...s4,
    appliedRegulations: ['DKU-2-1-2-ARTICLE-7', 'DKU-2-1-1-ARTICLE-47'],
    assumptions: [
      '가장 ΔGPA 효과가 큰 1과목만 재수강하고 나머지를 신규 학점으로 배분',
      `신규 과목 평균 ${assumedNewGrade}(${assumedNewPt.toFixed(1)}) 가정`,
    ],
    pros: ['평점 개선과 졸업학점 진도를 균형 있게 병행', '15학점 내외로 현실적인 학습 강도 유지'],
    cons: ['재수강 후보가 많다면 평점 회복이 여러 학기에 분산됨'],
  });

  // Strategy 5: 사용자 지정 목표 (when targetGpa is provided)
  const effectiveTarget = params.customTargetGpa ?? profile.targetGpa;
  if (effectiveTarget !== null && effectiveTarget !== undefined && effectiveTarget > 0) {
    const retakeGainQP = bestRetakes.reduce((s, c) => {
      const oldPt = c.grade === 'P' || c.grade === 'NP' ? 0 : GRADE_POINTS[c.grade];
      return s + (RETAKE_MAX_GRADE_POINT - oldPt) * c.credits;
    }, 0);
    const req = calculateRequiredGradeFromRawQP(
      baseRawQP + retakeGainQP,
      baseGpaCr,
      effectiveTarget,
      Math.max(1, s1NewCr)
    );
    strategies.push({
      id: 'custom_target',
      title: `목표 평점 ${effectiveTarget.toFixed(2)} 달성 전략`,
      tagline: req.achievable
        ? `최적 재수강 ${bestRetakeCr}학점 + 신규 ${s1NewCr}학점 평균 ${req.requiredGpa.toFixed(2)} 필요`
        : `단일 학기 달성 어려움 (필요 평균 ${req.requiredGpa.toFixed(2)} > 4.50)`,
      retakeCourses: bestRetakes,
      ...s1,
      appliedRegulations: ['DKU-2-1-2-ARTICLE-7', 'DKU-2-1-2-ARTICLE-7-3'],
      assumptions: [
        `사용자 목표 평점 ${effectiveTarget.toFixed(2)} 기준 원시 평점합계 역산`,
        req.message,
      ],
      pros: ['목표 평점 달성을 위해 신규 과목에서 필요한 최소 평점을 정확히 제시'],
      cons: req.achievable
        ? ['실제 개설 과목 및 수강신청 성공 여부에 따라 계획 조정이 필요함']
        : ['1학기만으로 목표 달성이 어려워 다학기 분산 또는 학점포기 병행 검토 필요'],
    });
  }

  return {
    baseGpa,
    baseEarnedCredits: baseEarned,
    baseGpaCredits: baseGpaCr,
    maxSemesterCredits,
    assumedNewGrade,
    strategies,
    officialCaveats: [
      '학칙 시행세칙 제5조(수강신청 학점) 및 제7조(재수강 학기당 6학점·최고 A 상한)를 반영한 참고 시뮬레이션입니다.',
      '학사학위취득유예 상태에서는 재수강과 학점포기 모두 불가합니다.',
      '실제 과목 개설 여부와 학과별 수강 제한은 단국대 포털 강의시간표에서 확인해야 합니다.',
    ],
  };
}

/**
 * Core Feature 3: AI 학사행정 해결 플랜 (Academic Admin Resolution Plan)
 * Personal Situation -> Official Rules -> Conditions -> Option Comparison -> Documents -> Office -> Schedule Suggestion
 * NEVER mutates personal DB automatically.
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
      ? `현재 MY 단잇 등록 기준 확정 평점 ${summary.cumulativeGpa !== null ? summary.cumulativeGpa.toFixed(2) : '산정 불가'}, 취득 ${summary.earnedCredits}학점, C+ 이하 재수강 후보 ${summary.retakeCandidates.length}과목입니다.`
      : '현재 MY 단잇에 등록된 개인 성적은 없으며, 공식 학칙 기준으로 맞춤 해결 절차를 안내합니다.';

  if (/학사\s*경고|제적\s*걱정|평점\s*1\.75/.test(q)) {
    return {
      topic: 'academic_warning',
      title: '학사경고 예방 및 성적 회복 해결 플랜',
      situationAnalysis: situationPrefix,
      regulationIds: ['DKU-2-1-2-ARTICLE-8', 'DKU-2-1-1-ARTICLE-43', 'DKU-2-1-2-ARTICLE-7'],
      applicableConditions: [
        '정규 학기 평점평균 1.75 미만 시 학사경고 대상이 될 수 있으며, 누적 횟수에 따라 제적 기준이 적용됩니다.',
        'C+ 이하 과목은 한 학기 최대 6학점, 최고 A(4.0) 상한으로 재수강할 수 있습니다.',
      ],
      optionComparison: [
        {
          option: '수강 부담 축소 + 핵심 재수강',
          benefit: '과목 수 축소로 다음 학기 평점 1.75 이상 안정 확보',
          risk: '취득학점 증가 속도 완만',
        },
        {
          option: '일반휴학 후 재정비',
          benefit: '학업 여건이 안 될 때 추가 학사경고 누적 방지',
          risk: '졸업 시점 1학기 이상 순연',
        },
      ],
      requiredDocuments: ['포털 학적·성적 조회 내역', '지도교수 상담 또는 학습지원 프로그램 신청서(해당 시)'],
      departmentContact: '단국대학교 교무처 학사팀 및 소속 학과 사무실 (포털 웹정보시스템)',
      suggestedSchedulePrompt: '다음 학기 수강신청 마감일을 개인 일정으로 등록해 둘까요? 예: "2026-08-20 수강신청 마감 개인 일정 등록해줘"',
    };
  }

  if (/졸업\s*유예|초과\s*학기/.test(q) && /고민|플랜|해결|전략|계획|어떻게/.test(q)) {
    return {
      topic: 'graduation_deferral',
      title: '졸업유예 · 초과학기 · 재수강 의사결정 플랜',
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
      suggestedSchedulePrompt: '졸업유예 신청 마감일을 MY 단잇 일정에 등록해 둘까요? 예: "2026-07-15 졸업유예 신청 개인 일정 등록해줘"',
    };
  }

  if (/휴학.*복학|휴학.*플랜|휴학.*해결/.test(q)) {
    return {
      topic: 'leave_return',
      title: '휴학 · 복학 학사행정 해결 플랜',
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
      suggestedSchedulePrompt: '휴학·복학 신청 마감일을 일정에 등록해 둘까요? 예: "2026-08-10 복학 신청 마감 개인 일정 등록해줘"',
    };
  }

  return null;
}
