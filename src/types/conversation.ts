import type { CampusOption, UserRole } from './life';
import type { Article, AudienceScope } from './regulation';

export type ConversationIntent =
  | 'greeting'
  | 'gratitude'
  | 'eligibility'
  | 'condition'
  | 'definition'
  | 'application_method'
  | 'deadline'
  | 'quantity'
  | 'cost'
  | 'comparison'
  | 'exception'
  | 'calculation'
  | 'source_request'
  | 'explanation'
  | 'follow_up'
  | 'correction'
  | 'topic_change'
  | 'out_of_scope'
  | 'unknown';

export type ConversationTopic =
  | 'retake'
  | 'semester_retake'
  | 'credit_waiver'
  | 'leave_of_absence'
  | 'return_to_school'
  | 'attendance'
  | 'excused_absence'
  | 'probation_expulsion'
  | 'graduation'
  | 'graduation_deferral'
  | 'early_graduation'
  | 'course_credits'
  | 'transfer'
  | 'multi_major'
  | 'scholarship'
  | 'student_benefit'
  | 'career'
  | 'extracurricular'
  | 'certificate'
  | 'general';

export type DegreeType = 'bachelor' | 'master' | 'doctor' | 'combined';

export type DialoguePolicyAction =
  | 'GREET'
  | 'THANK'
  | 'CLARIFY_SLOT'
  | 'RUN_TOOL'
  | 'COMPARE_SYSTEMS'
  | 'SHOW_SOURCE'
  | 'FOLLOW_UP_CONTEXT'
  | 'SEARCH_RETRIEVAL'
  | 'OUT_OF_SCOPE';

export interface ExtractedEntities {
  studentType?: 'undergraduate' | 'graduate';
  degreeType?: DegreeType;
  collegeOrDept?: string;
  grade?: number;
  admissionYear?: number;
  campus?: CampusOption;
  credits?: number[];
  gpa?: number[];
  courseGrade?: string;
  semesters?: number;
  count?: number;
  articleRef?: string;
  isGraduationDeferred?: boolean;
  isSpecialGradSchool?: boolean;
  mentionedTopics?: ConversationTopic[];
}

export interface PendingClarification {
  slotName: 'studentType' | 'degreeType' | 'topic';
  originalQuery: string;
  question: string;
  options: Array<{ label: string; value: string }>;
}

export type RequestedAnswerType =
  | 'definition'
  | 'yes_no'
  | 'numeric_limit'
  | 'deadline'
  | 'procedure'
  | 'location'
  | 'documents'
  | 'cost'
  | 'comparison'
  | 'exception'
  | 'calculation'
  | 'personal_decision'
  | 'explanation';

export type ContextRelation =
  | 'new_question'
  | 'follow_up'
  | 'correction'
  | 'add_condition'
  | 'topic_switch'
  | 'multi_question';

export interface QueryUnderstandingResult {
  originalQuery: string;
  normalizedQuery: string;
  topics: ConversationTopic[];
  intent: ConversationIntent;
  requestedAnswer: RequestedAnswerType;
  requestedFacts: string[];
  entities: ExtractedEntities;
  explicitConstraints: string[];
  missingInformation: string[];
  contextRelation: ContextRelation;
  requiredTools: string[];
  needsClarification: boolean;
  clarificationQuestion: string | null;
  source?: 'rule' | 'local-llm';
  llmRewrittenQueries?: string[];
  llmFallbackReason?: string;
}

export interface PreRetrievalLLMUnderstanding {
  usedLLM: boolean;
  intent?: ConversationIntent;
  topics?: ConversationTopic[];
  rewrittenQueries?: string[];
  entities?: Partial<ExtractedEntities>;
  missingSlots?: string[];
  needsClarification?: boolean;
  clarificationQuestion?: string | null;
  fallbackReason?: string;
}

export type EvidenceUnitKind =
  | 'article'
  | 'paragraph'
  | 'item'
  | 'table_row'
  | 'notice'
  | 'life_item';

export interface EvidenceUnit {
  id: string;
  kind: EvidenceUnitKind;
  sourceLabel: string;
  articleId?: string;
  paragraphNumber?: number;
  tableId?: string;
  rowIndex?: number;
  lifeItemId?: string;
  noticeId?: string;
  noticePolicyOnly?: boolean;
  text: string;
  relevanceScore: number;
  matchedFacts: string[];
}

export type EvidenceSufficiencyStatus =
  | 'supported'
  | 'partially_supported'
  | 'unsupported'
  | 'conflicting';

export interface FactSupportItem {
  fact: string;
  status: EvidenceSufficiencyStatus;
  evidenceUnitIds: string[];
  note?: string;
}

export interface EvidenceSufficiencyCheck {
  overallStatus: EvidenceSufficiencyStatus;
  factChecks: FactSupportItem[];
  supportedFacts: string[];
  unsupportedFacts: string[];
  needsSupplementarySearch: boolean;
  supplementaryQuery?: string;
}

export interface DialogueTurnSummary {
  turn: number;
  userQuery: string;
  rewrittenQuery: string;
  intent: ConversationIntent;
  topic: ConversationTopic | null;
  policyAction: DialoguePolicyAction;
  primaryArticleId: string | null;
  assistantAnswer?: string;
}

export interface ConversationHistoryMessage {
  role: 'user' | 'assistant';
  text: string;
  answer?: import('./regulation').StructuredAnswer;
}

export interface AnswerSource {
  kind: 'regulation' | 'life' | 'notice';
  id: string;
  label: string;
  url: string;
}

export interface DialogueState {
  lastTurnId?: string;
  conversationId: string;
  activeTopic: ConversationTopic | null;
  previousTopic: ConversationTopic | null;
  activeIntent: ConversationIntent;
  studentType: AudienceScope;
  userRole: UserRole;
  campus: CampusOption;
  grade: number | null;
  admissionYear: number | null;
  extractedEntities: ExtractedEntities;
  activeSlots: Record<string, string | number | boolean>;
  missingSlots: string[];
  previousQuery: string | null;
  rewrittenQuery: string | null;
  lastRetrievedArticles: Article[];
  lastLifeItemIds?: string[];
  lastAnswerSummary: string | null;
  dialogueHistory: DialogueTurnSummary[];
  turnCount: number;
  pendingClarification: PendingClarification | null;
  persistentEntities?: ExtractedEntities;
  lastInputScope?: AudienceScope;
  lastAnswerSources?: AnswerSource[];
}

export interface ComparisonTableData {
  title: string;
  headers: string[];
  rows: string[][];
}

export interface CalculationResultData {
  title: string;
  headline: string;
  details: string[];
  formulaNote: string;
}

export interface ConversationMeta {
  turnId?: string;
  conversationId: string;
  turnCount: number;
  intent: ConversationIntent;
  topic: ConversationTopic | null;
  previousTopic: ConversationTopic | null;
  topicSwitched: boolean;
  originalQuery: string;
  rewrittenQuery: string;
  wasRewritten: boolean;
  policyAction: DialoguePolicyAction;
  extractedEntities: ExtractedEntities;
  quickReplies?: string[];
  comparisonTable?: ComparisonTableData;
  calculationResult?: CalculationResultData;
  understanding?: QueryUnderstandingResult;
  evidenceUnits?: EvidenceUnit[];
  evidenceSufficiency?: EvidenceSufficiencyCheck;
  persistentEntities?: ExtractedEntities;
  pendingClarification?: PendingClarification | null;
  lastInputScope?: AudienceScope;
  persistentScope?: AudienceScope;
}
