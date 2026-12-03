import type { ZodType } from 'zod';
import type { AudienceScope } from './regulation';

export type AgentGoal =
  | 'target_gpa'
  | 'retake_vs_withdrawal'
  | 'grad_and_career_prep'
  | 'benefit_exploration'
  | 'graduate_degree_prep'
  | 'scholarship_search'
  | 'credit_planning'
  | 'regulation_comparison'
  | 'personal_grade_manage'
  | 'personal_grade_query';

export type ToolId =
  // P0 tools
  | 'searchRegulations'
  | 'searchCampusLife'
  | 'calculateGPA'
  | 'calculateTargetGPA'
  | 'simulateRetake'
  | 'simulateWithdrawal'
  | 'compareRegulations'
  // P1 tools
  | 'calculateRemainingCredits'
  | 'createGraduationChecklist'
  | 'findScholarships'
  | 'findStudentBenefits'
  | 'findAcademicService'
  | 'createActionPlan'
  // Personal Academic Manager tools (Read vs Mutation separated)
  | 'addCourseRecords'
  | 'updateCourseRecord'
  | 'deleteCourseRecord'
  | 'getSemesterGrades'
  | 'getCumulativeGPA'
  | 'getMajorGPA'
  | 'analyzeRetakeCandidates'
  | 'getGraduationProgress';

export type ToolExecutionMode =
  | 'deterministic_calc'
  | 'local_retrieval'
  | 'structured_builder'
  | 'personal_read'
  | 'personal_mutation';
export type ToolRiskLevel = 'low' | 'medium';

export interface ToolDefinition<TInput = unknown, TOutput = unknown> {
  toolId: ToolId;
  tier: 'P0' | 'P1';
  name: string;
  description: string;
  inputSchema: ZodType<TInput>;
  outputSchema: ZodType<TOutput>;
  requiredSlots: string[];
  supportedAudience: Array<AudienceScope>;
  requiredEvidence: boolean;
  executionMode: ToolExecutionMode;
  timeout: number; // ms
  riskLevel: ToolRiskLevel;
  requiresConfirmation?: boolean;
  enabled: boolean;
}

export interface AgentPlanStep {
  stepId: string;
  toolId: ToolId;
  label: string; // Concise Korean UI status label (e.g., "목표 평점 계산")
  arguments?: Record<string, unknown>;
  argumentsFromState?: string[];
  dependsOn?: string[];
}

export interface AgentPlan {
  goal: AgentGoal;
  goalLabel: string;
  requiredInputs: string[];
  steps: AgentPlanStep[];
  revisionCount: number;
  plannerSource: 'rule_planner' | 'local_llm_planner';
}

export interface ToolExecutionRecord {
  stepId: string;
  toolId: ToolId;
  label: string;
  status: 'completed' | 'failed' | 'skipped' | 'cancelled' | 'blocked';
  input: Record<string, unknown>;
  output?: unknown;
  evidenceIds: string[];
  assumptions?: string[];
  error?: string;
  latencyMs: number;
}

export interface ActionPlanItem {
  id: string;
  category: 'academic' | 'career' | 'benefit' | 'scholarship' | 'graduate';
  title: string;
  detail: string;
  officialUrl?: string;
  sourceRef?: string;
  checked?: boolean;
}

export interface AgentInteractiveCard {
  kind: 'gpa_analysis' | 'retake_vs_withdrawal' | 'action_plan' | 'benefits_summary';
  title: string;
  headline: string;
  metrics?: Array<{ label: string; value: string; highlight?: boolean }>;
  assumptions: string[];
  officialCaution?: string;
  actionItems?: ActionPlanItem[];
}

export interface AgentState {
  conversationId: string;
  activeGoal: AgentGoal | null;
  pendingPlan: AgentPlan | null;
  completedSteps: ToolExecutionRecord[];
  pendingSteps: AgentPlanStep[];
  requiredInputs: string[];
  collectedInputs: Record<string, number | string | boolean>;
  toolResults: Record<string, unknown>;
  evidenceIds: string[];
  executionStatus: 'idle' | 'awaiting_input' | 'running' | 'completed' | 'failed' | 'cancelled';
  cancellationState: boolean;
  revisionCount: number;
}

export interface AgentMeta {
  usedAgent: boolean;
  goal: AgentGoal;
  goalLabel: string;
  plannerSource: 'rule_planner' | 'local_llm_planner';
  executionStatus: AgentState['executionStatus'];
  executedSteps: ToolExecutionRecord[];
  missingInputs?: string[];
  interactiveCard?: AgentInteractiveCard;
  validationPassed: boolean;
  fallbackTriggered: boolean;
  fallbackReason?: string;
  totalLatencyMs: number;
}
