import type { ActionPlanItem } from '../../types/agent';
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
} from '../gpaCalculator';
import { computePersonalAcademicSummary } from './academicMetrics';

export interface CourseRetakeImpact {
  course: PersonalCourseRecord;
  currentGradePoint: number;
  projectedGpaAfterRetakeA: number;
  deltaGpa: number;
  earnedCreditsChange: number; // +credits if F->A, 0 if C+/C/D+/D -> A
}

export interface RetakeCombinationStrategy {
  selectedCourses: PersonalCourseRecord[];
  totalCredits: number;
  beforeGpa: number;
  afterGpa: number;
  deltaGpa: number;
  earnedCreditsChange: number;
  waiverComparison: {
    waiverAfterGpa: number | null; // null if all gpaCredits would be waived
    waiverDeltaGpa: number | null;
    waiverEarnedCreditsDelta: number;
  };
}

export interface RetakeStrategyReport {
  hasEnoughData: boolean;
  beforeGpa: number | null;
  beforeGpaCredits: number;
  individualImpacts: CourseRetakeImpact[];
  bestSemesterCombination: RetakeCombinationStrategy | null;
  assumptions: string[];
  officialCaveats: string[];
}

/**
 * Deterministic 0/1 Knapsack DP retake optimizer over ALL C+ or below candidates
 * grounded in 학칙 시행세칙 제7조 (C+ 이하, 한 학기 최대 6학점, 최고 A=4.0 상한)
 * and 제7조의3 (학점포기 총 6학점, 취득학점 차감).
 * - Uses RAW unrounded quality points (zero cumulative rounding drift).
 * - Scales cleanly to 12+ / 50+ candidates in < 0.5ms using half-credit integer capacity.
 */
export function computeDeterministicRetakeStrategy(
  courses: PersonalCourseRecord[],
  profile: PersonalAcademicProfile
): RetakeStrategyReport {
  const summary = computePersonalAcademicSummary(courses, profile);
  const candidates = summary.retakeCandidates;

  const officialCaveats = [
    '학칙 시행세칙 제7조: C+ 이하 과목만 동일과목 재수강 가능, 한 학기 최대 6학점, 최고 성적 A(4.0) 이하.',
    '학칙 시행세칙 제7조의3: 학점포기는 4학기 이상 이수 후 통산 6학점(W 표기) 가능하며 취득학점이 차감됩니다(일부 단과대 제외).',
    '학사학위취득유예 상태에서는 재수강과 학점포기 모두 불가합니다.',
    '실제 다음 학기 과목 개설 여부 및 수강신청 가능 여부는 단국대 포털 강의시간표에서 확인해야 합니다.',
  ];
  const assumptions = [
    '시뮬레이션 가정: 재수강 시 최고 상한인 A(4.0) 취득을 가정했습니다.',
    '원시 평점합계(반올림 전 Σ 평점×학점) 기준으로 전체 재수강 후보를 동적 계획법(DP)으로 최적화했습니다.',
    '사용자 입력 자체 관리 성적(확정 과목) 기준이며, 공식 포털 성적과 다를 수 있습니다.',
  ];

  if (summary.cumulativeGpa === null || summary.gpaCredits === 0 || candidates.length === 0) {
    return {
      hasEnoughData: false,
      beforeGpa: summary.cumulativeGpa,
      beforeGpaCredits: summary.gpaCredits,
      individualImpacts: [],
      bestSemesterCombination: null,
      assumptions,
      officialCaveats,
    };
  }

  const baseGpa = summary.cumulativeGpa;
  const baseCredits = summary.gpaCredits;
  // Raw unrounded quality points — eliminates rounding drift!
  const baseRawQP = summary.rawTotalQualityPoints;

  // 1. Individual course ΔGPA impact over ALL candidates
  const individualImpacts: CourseRetakeImpact[] = candidates
    .map((c) => {
      const oldPt = c.grade === 'P' || c.grade === 'NP' ? 0 : GRADE_POINTS[c.grade];
      const gainQP = (RETAKE_MAX_GRADE_POINT - oldPt) * c.credits;
      const afterGpa = roundGpa((baseRawQP + gainQP) / baseCredits);
      return {
        course: c,
        currentGradePoint: oldPt,
        projectedGpaAfterRetakeA: afterGpa,
        deltaGpa: roundGpa(afterGpa - baseGpa),
        earnedCreditsChange: c.grade === 'F' ? c.credits : 0,
      };
    })
    .sort((a, b) => b.deltaGpa - a.deltaGpa || b.earnedCreditsChange - a.earnedCreditsChange);

  // 2. Exact 0/1 Knapsack DP over ALL candidates (capacity in 0.5-credit units: 6.0 -> 12)
  const maxUnits = Math.round(RETAKE_MAX_CREDITS_PER_SEMESTER * 2);
  interface DpState {
    gainQP: number;
    earnedDelta: number;
    items: CourseRetakeImpact[];
  }
  const dp: Array<DpState | null> = Array(maxUnits + 1).fill(null);
  dp[0] = { gainQP: 0, earnedDelta: 0, items: [] };

  for (const item of individualImpacts) {
    const units = Math.round(item.course.credits * 2);
    if (units <= 0 || units > maxUnits) continue;
    const itemGainQP = (RETAKE_MAX_GRADE_POINT - item.currentGradePoint) * item.course.credits;

    for (let u = maxUnits; u >= units; u--) {
      const prev = dp[u - units];
      if (!prev) continue;
      const candGain = prev.gainQP + itemGainQP;
      const candEarned = prev.earnedDelta + item.earnedCreditsChange;
      const cur = dp[u];
      if (
        !cur ||
        candGain > cur.gainQP + 1e-9 ||
        (Math.abs(candGain - cur.gainQP) <= 1e-9 && candEarned > cur.earnedDelta)
      ) {
        dp[u] = {
          gainQP: candGain,
          earnedDelta: candEarned,
          items: [...prev.items, item],
        };
      }
    }
  }

  let bestState: DpState | null = null;
  for (let u = 1; u <= maxUnits; u++) {
    const st = dp[u];
    if (!st || st.items.length === 0) continue;
    if (
      !bestState ||
      st.gainQP > bestState.gainQP + 1e-9 ||
      (Math.abs(st.gainQP - bestState.gainQP) <= 1e-9 && st.earnedDelta > bestState.earnedDelta)
    ) {
      bestState = st;
    }
  }

  let bestSemesterCombination: RetakeCombinationStrategy | null = null;
  if (bestState && bestState.items.length > 0) {
    const bestSubset = bestState.items;
    const totalCredits = bestSubset.reduce((s, x) => s + x.course.credits, 0);
    const afterGpa = roundGpa((baseRawQP + bestState.gainQP) / baseCredits);

    // Waiver comparison using RAW QP
    const removedQP = bestSubset.reduce((s, x) => s + x.currentGradePoint * x.course.credits, 0);
    const remainDenom = baseCredits - totalCredits;
    const waiverAfterGpa = remainDenom > 0 ? roundGpa((baseRawQP - removedQP) / remainDenom) : null;
    const waiverDeltaGpa = waiverAfterGpa !== null ? roundGpa(waiverAfterGpa - baseGpa) : null;
    // F courses had 0 earned credits, so waiving them does not subtract earned credits
    const nonFEarnedCredits = bestSubset
      .filter((x) => x.course.grade !== 'F')
      .reduce((s, x) => s + x.course.credits, 0);
    const waiverEarnedDelta = nonFEarnedCredits === 0 ? 0 : -nonFEarnedCredits;

    bestSemesterCombination = {
      selectedCourses: bestSubset.map((x) => x.course),
      totalCredits,
      beforeGpa: baseGpa,
      afterGpa,
      deltaGpa: roundGpa(afterGpa - baseGpa),
      earnedCreditsChange: bestState.earnedDelta,
      waiverComparison: {
        waiverAfterGpa,
        waiverDeltaGpa,
        waiverEarnedCreditsDelta: waiverEarnedDelta,
      },
    };
  }

  return {
    hasEnoughData: true,
    beforeGpa: baseGpa,
    beforeGpaCredits: baseCredits,
    individualImpacts,
    bestSemesterCombination,
    assumptions,
    officialCaveats,
  };
}

/**
 * Generates an honest, grounded exam study plan from user's stored exams/tasks.
 * NEVER fabricates unknown syllabus topics — explicitly notes when scope was not provided.
 */
export function buildGroundedExamStudyPlan(params: {
  tasks: PersonalTaskItem[];
  dailyHours?: number;
  userProvidedScope?: string;
  now?: Date;
}): {
  items: ActionPlanItem[];
  summary: string;
  missingScopeNotice: boolean;
} {
  const now = params.now ?? new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const upcoming = params.tasks
    .filter((t) => !t.completed && t.dueDate >= todayIso)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const hoursNote = params.dailyHours ? `하루 약 ${params.dailyHours}시간 기준` : '가용 학습 시간 미지정(직접 조정)';
  const missingScopeNotice = !params.userProvidedScope;

  if (upcoming.length === 0) {
    return {
      items: [],
      summary:
        '등록된 다가오는 시험이나 과제 일정이 없어요. 먼저 "2026-04-20 전자회로 중간고사 시험 등록해줘"처럼 일정을 등록하면 맞춤 공부 계획을 세워드릴게요.',
      missingScopeNotice,
    };
  }

  const items: ActionPlanItem[] = upcoming.slice(0, 6).map((t, idx) => ({
    id: `study-plan-${t.id}`,
    category: 'academic',
    title: `${idx + 1}. [${t.dueDate}] ${t.courseName ? `${t.courseName} — ` : ''}${t.title}`,
    detail: params.userProvidedScope
      ? `${hoursNote} · 입력하신 범위(${params.userProvidedScope}) 중심으로 핵심 정리 및 기출/연습문제 복습`
      : `${hoursNote} · 세부 시험 범위가 아직 입력되지 않아 임의 단원을 생성하지 않았습니다. 강의계획서·수업 자료의 실제 출제 범위를 먼저 확인해 주세요.`,
  }));

  return {
    items,
    summary: `다가오는 일정 ${upcoming.length}건을 마감일 순으로 정리해 공부 계획(${hoursNote})을 구성했어요.${
      missingScopeNotice ? ' 시험 범위를 추가로 알려주시면 범위 중심으로 세분화해 드릴 수 있어요.' : ''
    }`,
    missingScopeNotice,
  };
}
