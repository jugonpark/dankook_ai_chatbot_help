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
    waiverAfterGpa: number;
    waiverDeltaGpa: number;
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
 * Deterministic combinatorial retake optimizer grounded in 학칙 시행세칙 제7조 (C+ 이하, 학기 최대 6학점, 최고 A 상한)
 * and 제7조의3 (학점포기 총 6학점, 취득학점 차감). Zero LLM arithmetic!
 */
export function computeDeterministicRetakeStrategy(
  courses: PersonalCourseRecord[],
  profile: PersonalAcademicProfile
): RetakeStrategyReport {
  const summary = computePersonalAcademicSummary(courses, profile);
  const candidates = summary.retakeCandidates;

  const officialCaveats = [
    '학칙 시행세칙 제7조: C+ 이하 과목만 동일과목 재수강 가능, 한 학기 최대 6학점, 최고 성적 A(4.0) 이하.',
    '학사학위취득유예 상태에서는 재수강과 학점포기 모두 불가합니다.',
    '실제 다음 학기 과목 개설 여부 및 수강신청 가능 여부는 단국대 포털 강의시간표에서 확인해야 합니다.',
  ];
  const assumptions = [
    '시뮬레이션 가정: 재수강 시 최고 상한인 A(4.0) 취득을 가정했습니다.',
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
  const baseQP = baseGpa * baseCredits;

  // 1. Individual course ΔGPA impact
  const individualImpacts: CourseRetakeImpact[] = candidates
    .map((c) => {
      const oldPt = c.grade === 'P' || c.grade === 'NP' ? 0 : GRADE_POINTS[c.grade];
      const gainQP = (RETAKE_MAX_GRADE_POINT - oldPt) * c.credits;
      const afterGpa = roundGpa((baseQP + gainQP) / baseCredits);
      return {
        course: c,
        currentGradePoint: oldPt,
        projectedGpaAfterRetakeA: afterGpa,
        deltaGpa: roundGpa(afterGpa - baseGpa),
        earnedCreditsChange: c.grade === 'F' ? c.credits : 0,
      };
    })
    .sort((a, b) => b.deltaGpa - a.deltaGpa || b.earnedCreditsChange - a.earnedCreditsChange);

  // 2. Exact subset optimization for <= 6 credits per semester (capped to top 12 candidates for instant <1ms runtime)
  const pool = individualImpacts.slice(0, 12);
  let bestSubset: CourseRetakeImpact[] = [];
  let bestAfterGpa = baseGpa;
  let bestEarnedDelta = 0;

  const totalSubsets = 1 << pool.length;
  for (let mask = 1; mask < totalSubsets; mask++) {
    let subCredits = 0;
    let subGainQP = 0;
    let subEarned = 0;
    const picked: CourseRetakeImpact[] = [];

    for (let i = 0; i < pool.length; i++) {
      if ((mask & (1 << i)) !== 0) {
        const item = pool[i];
        subCredits += item.course.credits;
        if (subCredits > RETAKE_MAX_CREDITS_PER_SEMESTER) break;
        subGainQP += (RETAKE_MAX_GRADE_POINT - item.currentGradePoint) * item.course.credits;
        subEarned += item.earnedCreditsChange;
        picked.push(item);
      }
    }

    if (subCredits === 0 || subCredits > RETAKE_MAX_CREDITS_PER_SEMESTER) continue;
    const afterGpa = roundGpa((baseQP + subGainQP) / baseCredits);
    if (
      afterGpa > bestAfterGpa ||
      (afterGpa === bestAfterGpa && subEarned > bestEarnedDelta)
    ) {
      bestAfterGpa = afterGpa;
      bestEarnedDelta = subEarned;
      bestSubset = picked;
    }
  }

  let bestSemesterCombination: RetakeCombinationStrategy | null = null;
  if (bestSubset.length > 0) {
    const totalCredits = bestSubset.reduce((s, x) => s + x.course.credits, 0);
    const removedQP = bestSubset.reduce((s, x) => s + x.currentGradePoint * x.course.credits, 0);
    const remainDenom = Math.max(1, baseCredits - totalCredits);
    const waiverAfterGpa = roundGpa((baseQP - removedQP) / remainDenom);
    const waiverEarnedDelta = -bestSubset
      .filter((x) => x.course.grade !== 'F')
      .reduce((s, x) => s + x.course.credits, 0);

    bestSemesterCombination = {
      selectedCourses: bestSubset.map((x) => x.course),
      totalCredits,
      beforeGpa: baseGpa,
      afterGpa: bestAfterGpa,
      deltaGpa: roundGpa(bestAfterGpa - baseGpa),
      earnedCreditsChange: bestEarnedDelta,
      waiverComparison: {
        waiverAfterGpa,
        waiverDeltaGpa: roundGpa(waiverAfterGpa - baseGpa),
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
