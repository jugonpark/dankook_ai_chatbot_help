import { z } from 'zod';
import type { ToolDefinition, ToolId } from '../../types/agent';

const AudienceSchema = z.enum(['all', 'undergraduate', 'graduate']);
const LetterGradeSchema = z.enum(['A+', 'A', 'B+', 'B', 'C+', 'C', 'D+', 'D', 'F', 'P', 'NP']);

export const SearchRegulationsInputSchema = z.object({
  query: z.string().min(2).max(300),
  scope: AudienceSchema.default('all'),
});

export const SearchCampusLifeInputSchema = z.object({
  query: z.string().min(2).max(300),
  category: z
    .enum([
      'all',
      'student_benefit',
      'scholarship',
      'career',
      'extracurricular',
      'academic_guide',
      'campus_service',
      'graduation',
    ])
    .default('all'),
});

export const CalculateGPAInputSchema = z.object({
  currentGpaCredits: z.number().min(0).max(300),
  currentGpa: z.number().min(0).max(4.5),
  nextGpaCredits: z.number().min(1).max(30),
  expectedNextGpa: z.number().min(0).max(4.5),
  passFailCredits: z.number().min(0).max(30).default(0),
});

export const CalculateTargetGPAInputSchema = z.object({
  currentGpaCredits: z.number().min(1).max(300),
  currentGpa: z.number().min(0).max(4.5),
  targetGpa: z.number().min(0.1).max(4.5),
  remainingGpaCredits: z.number().min(1).max(160),
});

export const SimulateRetakeInputSchema = z.object({
  currentGpaCredits: z.number().min(3).max(300),
  currentGpa: z.number().min(0).max(4.5),
  retakeCredits: z.number().min(1).max(18),
  oldGrade: LetterGradeSchema.default('C+'),
  targetGrade: z.enum(['A+', 'A', 'B+', 'B', 'C+', 'C']).default('A'),
  isGraduationDeferred: z.boolean().default(false),
});

export const SimulateWithdrawalInputSchema = z.object({
  currentGpaCredits: z.number().min(3).max(300),
  currentGpa: z.number().min(0).max(4.5),
  waiveCredits: z.number().min(1).max(18),
  oldGrade: LetterGradeSchema.default('C+'),
  completedSemesters: z.number().min(1).max(16).default(4),
  isExcludedCollege: z.boolean().default(false),
  isGraduationDeferred: z.boolean().default(false),
});

export const CompareRegulationsInputSchema = z.object({
  query: z.string().min(2).max(300),
  topics: z.array(z.string()).default([]),
});

export const CalculateRemainingCreditsInputSchema = z.object({
  earnedCredits: z.number().min(0).max(300),
  requiredCredits: z.number().min(24).max(200).optional(),
  scope: AudienceSchema.default('undergraduate'),
});

export const CreateGraduationChecklistInputSchema = z.object({
  scope: AudienceSchema.default('undergraduate'),
  includeCareer: z.boolean().default(false),
  degreeType: z.enum(['bachelor', 'master', 'doctor', 'combined']).optional(),
});

export const FindScholarshipsInputSchema = z.object({
  query: z.string().default('장학금'),
  scope: AudienceSchema.default('undergraduate'),
});

export const FindStudentBenefitsInputSchema = z.object({
  query: z.string().default('무료 학생 혜택 소프트웨어'),
  role: z.string().optional(),
});

export const FindAcademicServiceInputSchema = z.object({
  query: z.string().min(2).max(200),
});

export const CreateActionPlanInputSchema = z.object({
  goal: z.string().min(2),
  scope: AudienceSchema.default('undergraduate'),
  includeCareer: z.boolean().default(false),
});

const GenericOutputSchema = z.object({
  ok: z.boolean(),
  summary: z.string(),
  evidenceIds: z.array(z.string()),
  assumptions: z.array(z.string()).default([]),
  data: z.record(z.string(), z.unknown()).optional(),
});

export const AGENT_TOOL_REGISTRY: Record<ToolId, ToolDefinition> = {
  // === P0 Tools ===
  searchRegulations: {
    toolId: 'searchRegulations',
    tier: 'P0',
    name: '학칙·시행세칙 검색',
    description: '단국대학교 공식 학칙·시행세칙 4종에서 관련 조항과 근거를 검색합니다.',
    inputSchema: SearchRegulationsInputSchema,
    outputSchema: GenericOutputSchema,
    requiredSlots: ['query'],
    supportedAudience: ['all', 'undergraduate', 'graduate'],
    requiredEvidence: true,
    executionMode: 'local_retrieval',
    timeout: 4000,
    riskLevel: 'low',
    enabled: true,
  },
  searchCampusLife: {
    toolId: 'searchCampusLife',
    tier: 'P0',
    name: '대학생활 정보 검색',
    description: '공식 학교 혜택, 장학금, 취업 지원, 학사행정 안내를 검색합니다.',
    inputSchema: SearchCampusLifeInputSchema,
    outputSchema: GenericOutputSchema,
    requiredSlots: ['query'],
    supportedAudience: ['all', 'undergraduate', 'graduate'],
    requiredEvidence: true,
    executionMode: 'local_retrieval',
    timeout: 3000,
    riskLevel: 'low',
    enabled: true,
  },
  calculateGPA: {
    toolId: 'calculateGPA',
    tier: 'P0',
    name: '예상 누적 평점 계산',
    description: '현재 평점 반영 학점과 다음 학기 예상 성적으로 누적 평점을 결정론적으로 계산합니다(P/F 제외).',
    inputSchema: CalculateGPAInputSchema,
    outputSchema: GenericOutputSchema,
    requiredSlots: ['currentGpaCredits', 'currentGpa', 'nextGpaCredits', 'expectedNextGpa'],
    supportedAudience: ['all', 'undergraduate', 'graduate'],
    requiredEvidence: true,
    executionMode: 'deterministic_calc',
    timeout: 1500,
    riskLevel: 'low',
    enabled: true,
  },
  calculateTargetGPA: {
    toolId: 'calculateTargetGPA',
    tier: 'P0',
    name: '목표 평점 달성 가능성 계산',
    description: '현재 평점·평점 반영 학점·남은 평점 반영 학점을 기준으로 목표 평점 도달 필요 성적을 계산합니다.',
    inputSchema: CalculateTargetGPAInputSchema,
    outputSchema: GenericOutputSchema,
    requiredSlots: ['currentGpaCredits', 'currentGpa', 'targetGpa', 'remainingGpaCredits'],
    supportedAudience: ['all', 'undergraduate', 'graduate'],
    requiredEvidence: true,
    executionMode: 'deterministic_calc',
    timeout: 1500,
    riskLevel: 'low',
    enabled: true,
  },
  simulateRetake: {
    toolId: 'simulateRetake',
    tier: 'P0',
    name: '재수강 효과 시뮬레이션',
    description: '학칙 시행세칙 제7조(C+ 이하, 학기 최대 6학점, 최고 A 상한)에 따라 재수강 후 평점 변화를 계산합니다.',
    inputSchema: SimulateRetakeInputSchema,
    outputSchema: GenericOutputSchema,
    requiredSlots: ['currentGpaCredits', 'currentGpa', 'retakeCredits'],
    supportedAudience: ['undergraduate', 'all'],
    requiredEvidence: true,
    executionMode: 'deterministic_calc',
    timeout: 1500,
    riskLevel: 'low',
    enabled: true,
  },
  simulateWithdrawal: {
    toolId: 'simulateWithdrawal',
    tier: 'P0',
    name: '학점포기 효과 시뮬레이션',
    description: '학칙 시행세칙 제7조의3(4학기 이상, 총 6학점 한도, W 처리·취득학점 차감)에 따라 학점포기 후 평점 변화를 계산합니다.',
    inputSchema: SimulateWithdrawalInputSchema,
    outputSchema: GenericOutputSchema,
    requiredSlots: ['currentGpaCredits', 'currentGpa', 'waiveCredits'],
    supportedAudience: ['undergraduate', 'all'],
    requiredEvidence: true,
    executionMode: 'deterministic_calc',
    timeout: 1500,
    riskLevel: 'low',
    enabled: true,
  },
  compareRegulations: {
    toolId: 'compareRegulations',
    tier: 'P0',
    name: '학사 제도 비교',
    description: '재수강 vs 학점포기, 휴학 vs 졸업유예, 졸업 vs 수료 등 공식 학사 제도를 비교합니다.',
    inputSchema: CompareRegulationsInputSchema,
    outputSchema: GenericOutputSchema,
    requiredSlots: ['query'],
    supportedAudience: ['all', 'undergraduate', 'graduate'],
    requiredEvidence: true,
    executionMode: 'structured_builder',
    timeout: 2000,
    riskLevel: 'low',
    enabled: true,
  },

  // === P1 Tools ===
  calculateRemainingCredits: {
    toolId: 'calculateRemainingCredits',
    tier: 'P1',
    name: '잔여 이수학점 계산',
    description: '현재 취득학점을 바탕으로 기준 졸업학점 대비 잔여 학점을 계산합니다(학과·입학연도별 별도 확인 필수).',
    inputSchema: CalculateRemainingCreditsInputSchema,
    outputSchema: GenericOutputSchema,
    requiredSlots: ['earnedCredits'],
    supportedAudience: ['all', 'undergraduate', 'graduate'],
    requiredEvidence: true,
    executionMode: 'deterministic_calc',
    timeout: 1500,
    riskLevel: 'low',
    enabled: true,
  },
  createGraduationChecklist: {
    toolId: 'createGraduationChecklist',
    tier: 'P1',
    name: '졸업·학위취득 체크리스트 생성',
    description: '학부 또는 대학원 공식 규정에 근거한 졸업·학위취득 확인 항목 체크리스트를 생성합니다.',
    inputSchema: CreateGraduationChecklistInputSchema,
    outputSchema: GenericOutputSchema,
    requiredSlots: [],
    supportedAudience: ['all', 'undergraduate', 'graduate'],
    requiredEvidence: true,
    executionMode: 'structured_builder',
    timeout: 1500,
    riskLevel: 'low',
    enabled: true,
  },
  findScholarships: {
    toolId: 'findScholarships',
    tier: 'P1',
    name: '장학금 제도 후보 탐색',
    description: '공식 교내·국가 장학금 후보와 신청 경로를 탐색합니다(실제 수혜 가능 여부는 포털 공지 확인 필요).',
    inputSchema: FindScholarshipsInputSchema,
    outputSchema: GenericOutputSchema,
    requiredSlots: [],
    supportedAudience: ['all', 'undergraduate', 'graduate'],
    requiredEvidence: true,
    executionMode: 'local_retrieval',
    timeout: 2500,
    riskLevel: 'low',
    enabled: true,
  },
  findStudentBenefits: {
    toolId: 'findStudentBenefits',
    tier: 'P1',
    name: '무료 학생 혜택 탐색',
    description: 'MS 365, MATLAB, SPSS, IT4U 등 단국대학교 공식 학생 무료 혜택을 탐색합니다.',
    inputSchema: FindStudentBenefitsInputSchema,
    outputSchema: GenericOutputSchema,
    requiredSlots: [],
    supportedAudience: ['all', 'undergraduate', 'graduate'],
    requiredEvidence: true,
    executionMode: 'local_retrieval',
    timeout: 2500,
    riskLevel: 'low',
    enabled: true,
  },
  findAcademicService: {
    toolId: 'findAcademicService',
    tier: 'P1',
    name: '교내 행정·취업 서비스 탐색',
    description: '취업진로센터, 영웅스토리, 인터넷 증명발급, 휴복학 신청 등 공식 교내 서비스 안내를 탐색합니다.',
    inputSchema: FindAcademicServiceInputSchema,
    outputSchema: GenericOutputSchema,
    requiredSlots: ['query'],
    supportedAudience: ['all', 'undergraduate', 'graduate'],
    requiredEvidence: true,
    executionMode: 'local_retrieval',
    timeout: 2500,
    riskLevel: 'low',
    enabled: true,
  },
  createActionPlan: {
    toolId: 'createActionPlan',
    tier: 'P1',
    name: '개인 맞춤 행동 계획 수립',
    description: '검색된 공식 규정과 교내 서비스를 바탕으로 체크 가능한 단계별 행동 계획을 생성합니다.',
    inputSchema: CreateActionPlanInputSchema,
    outputSchema: GenericOutputSchema,
    requiredSlots: ['goal'],
    supportedAudience: ['all', 'undergraduate', 'graduate'],
    requiredEvidence: true,
    executionMode: 'structured_builder',
    timeout: 1500,
    riskLevel: 'low',
    enabled: true,
  },
};

export const TOOL_ALLOWLIST = new Set<string>(Object.keys(AGENT_TOOL_REGISTRY));

export function isAllowlistedTool(toolId: string): toolId is ToolId {
  if (!TOOL_ALLOWLIST.has(toolId)) return false;
  return AGENT_TOOL_REGISTRY[toolId as ToolId].enabled;
}
