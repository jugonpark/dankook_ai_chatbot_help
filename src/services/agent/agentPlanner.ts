import { z } from 'zod';
import type { AgentGoal, AgentPlan, AgentPlanStep, ToolId } from '../../types/agent';
import type { AudienceScope } from '../../types/regulation';
import { isAllowlistedTool } from './toolRegistry';

export const MAX_TOOL_STEPS = 5;
export const MAX_PLAN_REVISIONS = 2;

const ProposedPlanSchema = z.object({
  goal: z.enum([
    'target_gpa',
    'retake_vs_withdrawal',
    'grad_and_career_prep',
    'benefit_exploration',
    'graduate_degree_prep',
    'scholarship_search',
    'credit_planning',
    'regulation_comparison',
  ]),
  goalLabel: z.string().min(2).max(80).optional(),
  requiredInputs: z.array(z.string()).default([]),
  steps: z
    .array(
      z.object({
        stepId: z.string().min(1).optional(),
        toolId: z.string().min(1),
        label: z.string().min(1).max(60).optional(),
        arguments: z.record(z.string(), z.unknown()).optional(),
        argumentsFromState: z.array(z.string()).optional(),
        dependsOn: z.array(z.string()).optional(),
      })
    )
    .min(1)
    .max(MAX_TOOL_STEPS),
});

export interface PlanValidationResult {
  valid: boolean;
  plan?: AgentPlan;
  errors: string[];
}

/**
 * Validates any structured plan (including optional Local LLM-proposed JSON plans)
 * against the strict Tool Allowlist, Zod schema, and MAX_TOOL_STEPS limit.
 */
export function validateProposedPlan(
  raw: unknown,
  source: 'rule_planner' | 'local_llm_planner' = 'local_llm_planner'
): PlanValidationResult {
  const parsed = ProposedPlanSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      valid: false,
      errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    };
  }

  const errors: string[] = [];
  const validatedSteps: AgentPlanStep[] = [];

  for (let i = 0; i < parsed.data.steps.length; i++) {
    const s = parsed.data.steps[i];
    if (!isAllowlistedTool(s.toolId)) {
      errors.push(`Unregistered or disabled tool blocked by allowlist: ${s.toolId}`);
      continue;
    }
    validatedSteps.push({
      stepId: s.stepId ?? `step-${i + 1}`,
      toolId: s.toolId as ToolId,
      label: s.label ?? s.toolId,
      arguments: s.arguments,
      argumentsFromState: s.argumentsFromState,
      dependsOn: s.dependsOn,
    });
  }

  if (errors.length > 0 || validatedSteps.length === 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    plan: {
      goal: parsed.data.goal,
      goalLabel: parsed.data.goalLabel ?? parsed.data.goal,
      requiredInputs: parsed.data.requiredInputs,
      steps: validatedSteps,
      revisionCount: 0,
      plannerSource: source,
    },
  };
}

/**
 * Deterministic rule-based planner for bounded academic goals.
 * Produces parallelizable independent steps and dependent sequential steps (max 5 tools).
 */
export function buildAgentPlan(params: {
  goal: AgentGoal;
  goalLabel: string;
  query: string;
  scope: AudienceScope;
  collectedInputs: Record<string, number | string | boolean>;
  revisionCount?: number;
}): { plan: AgentPlan; missingInputs: string[] } {
  const { goal, goalLabel, query, scope, collectedInputs } = params;
  const revisionCount = Math.min(MAX_PLAN_REVISIONS, params.revisionCount ?? 0);

  let requiredInputs: string[] = [];
  let steps: AgentPlanStep[] = [];

  switch (goal) {
    case 'target_gpa': {
      requiredInputs = ['currentGpaCredits', 'currentGpa', 'targetGpa', 'remainingGpaCredits'];
      steps = [
        {
          stepId: 'step-reg',
          toolId: 'searchRegulations',
          label: '관련 성적·재수강 학칙 확인',
          arguments: { query: '성적평가 평점 재수강 학점포기 기준', scope },
        },
        {
          stepId: 'step-calc',
          toolId: 'calculateTargetGPA',
          label: '목표 평점 달성 가능성 계산',
          argumentsFromState: [
            'currentGpaCredits',
            'currentGpa',
            'targetGpa',
            'remainingGpaCredits',
          ],
        },
      ];
      break;
    }

    case 'retake_vs_withdrawal': {
      requiredInputs = ['currentGpaCredits', 'currentGpa', 'retakeCredits'];
      steps = [
        {
          stepId: 'step-comp',
          toolId: 'compareRegulations',
          label: '재수강·학점포기 공식 규정 비교',
          arguments: { query: '재수강 학점포기 차이', topics: ['retake', 'credit_waiver'] },
        },
        {
          stepId: 'step-retake',
          toolId: 'simulateRetake',
          label: '재수강 효과 시뮬레이션',
          argumentsFromState: [
            'currentGpaCredits',
            'currentGpa',
            'retakeCredits',
            'oldGrade',
            'isGraduationDeferred',
          ],
        },
        {
          stepId: 'step-waiver',
          toolId: 'simulateWithdrawal',
          label: '학점포기 효과 시뮬레이션',
          argumentsFromState: [
            'currentGpaCredits',
            'currentGpa',
            'waiveCredits',
            'oldGrade',
            'completedSemesters',
            'isExcludedCollege',
            'isGraduationDeferred',
          ],
        },
      ];
      break;
    }

    case 'grad_and_career_prep': {
      const includeCareer = /취업|진로|자소서|면접/.test(query);
      steps = [
        {
          stepId: 'step-grad-reg',
          toolId: 'searchRegulations',
          label: '졸업요건 공식 학칙 확인',
          arguments: { query: '학부 졸업요건 졸업학점 학사학위취득유예', scope: 'undergraduate' },
        },
        {
          stepId: 'step-checklist',
          toolId: 'createGraduationChecklist',
          label: '졸업 준비 체크리스트 구성',
          arguments: { scope: 'undergraduate', includeCareer },
        },
        ...(includeCareer
          ? [
              {
                stepId: 'step-career',
                toolId: 'findAcademicService' as ToolId,
                label: '취업진로·비교과 지원 서비스 탐색',
                arguments: { query: '취업진로센터 자소서 면접 영웅스토리' },
              },
            ]
          : []),
        {
          stepId: 'step-plan',
          toolId: 'createActionPlan',
          label: '개인 맞춤 행동 계획 정리',
          arguments: { goal, scope: 'undergraduate', includeCareer },
          dependsOn: ['step-grad-reg', 'step-checklist'],
        },
      ];
      break;
    }

    case 'graduate_degree_prep': {
      steps = [
        {
          stepId: 'step-grad-rules',
          toolId: 'searchRegulations',
          label: '대학원 학위취득·논문심사 규정 확인',
          arguments: { query: '일반대학원 석사 박사 취득학점 논문심사', scope: 'graduate' },
        },
        {
          stepId: 'step-grad-checklist',
          toolId: 'createGraduationChecklist',
          label: '대학원 학위취득 체크리스트 구성',
          arguments: {
            scope: 'graduate',
            includeCareer: false,
            degreeType: collectedInputs.degreeType,
          },
        },
        {
          stepId: 'step-grad-plan',
          toolId: 'createActionPlan',
          label: '대학원 학위 준비 단계 정리',
          arguments: { goal, scope: 'graduate', includeCareer: false },
          dependsOn: ['step-grad-rules', 'step-grad-checklist'],
        },
      ];
      break;
    }

    case 'benefit_exploration': {
      steps = [
        {
          stepId: 'step-benefits',
          toolId: 'findStudentBenefits',
          label: '공식 무료 학생 혜택 탐색',
          arguments: { query: '무료 MS 365 MATLAB SPSS IT4U 학생 혜택' },
        },
        {
          stepId: 'step-services',
          toolId: 'findAcademicService',
          label: '관련 교내 서비스 확인',
          arguments: { query: '인터넷 증명발급 영웅스토리 취업진로센터' },
        },
      ];
      break;
    }

    case 'scholarship_search': {
      steps = [
        {
          stepId: 'step-scholar',
          toolId: 'findScholarships',
          label: '공식 장학금 제도 후보 탐색',
          arguments: { query: '성적장학금 성적향상 근로장학금 국가장학금', scope },
        },
        {
          stepId: 'step-scholar-reg',
          toolId: 'searchRegulations',
          label: '성적·장학 관련 학칙 확인',
          arguments: { query: '성적평가 학사경고 수강학점', scope },
        },
      ];
      break;
    }

    case 'credit_planning': {
      requiredInputs = ['earnedCredits'];
      steps = [
        {
          stepId: 'step-reg-credits',
          toolId: 'searchRegulations',
          label: '졸업 기본학점 규정 확인',
          arguments: {
            query: scope === 'graduate' ? '대학원 취득학점' : '학부 졸업요건 졸업학점',
            scope,
          },
        },
        {
          stepId: 'step-rem-credits',
          toolId: 'calculateRemainingCredits',
          label: '잔여 이수학점 계산',
          argumentsFromState: ['earnedCredits'],
          arguments: { scope },
        },
      ];
      break;
    }

    case 'regulation_comparison': {
      steps = [
        {
          stepId: 'step-cmp',
          toolId: 'compareRegulations',
          label: '공식 학사 제도 비교',
          arguments: { query },
        },
      ];
      break;
    }
  }

  const missingInputs = requiredInputs.filter(
    (slot) => collectedInputs[slot] === undefined || collectedInputs[slot] === null
  );

  return {
    plan: {
      goal,
      goalLabel,
      requiredInputs,
      steps: steps.slice(0, MAX_TOOL_STEPS),
      revisionCount,
      plannerSource: 'rule_planner',
    },
    missingInputs,
  };
}
