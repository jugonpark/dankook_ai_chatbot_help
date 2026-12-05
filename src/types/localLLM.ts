export type AIMode = 'fast' | 'local-ai' | 'advanced-ai';

export type LocalLLMStatus =
  | 'uninstalled'
  | 'downloading'
  | 'initializing'
  | 'ready'
  | 'analyzing'
  | 'generating'
  | 'unsupported'
  | 'error'
  | 'fallback';

export const AI_MODE_LABELS: Record<AIMode, { label: string; shortDesc: string }> = {
  fast: {
    label: '빠른 대화',
    shortDesc: '기존 학칙·대화 엔진 (추가 다운로드 없음, 모든 기기 지원)',
  },
  'local-ai': {
    label: '자연스러운 AI 대화',
    shortDesc: '브라우저 경량 AI 모델로 복합 질문 분석 및 근거 기반 자연어 설명',
  },
  'advanced-ai': {
    label: '고급 AI 대화 (실험)',
    shortDesc: '고성능 기기용 상위 모델 (다중 조건 질문 심화 설명)',
  },
};

export const LLM_STATUS_LABELS: Record<LocalLLMStatus, string> = {
  uninstalled: '모델 미설치',
  downloading: '다운로드 중',
  initializing: '초기화 중',
  ready: 'AI 준비 완료',
  analyzing: '답변 분석 중',
  generating: '답변 생성 중',
  unsupported: '기기 미지원',
  error: '모델 오류',
  fallback: '빠른 대화 모드 전환',
};

export interface WebGPUCapabilityReport {
  hasNavigatorGpu: boolean;
  adapterAvailable: boolean;
  deviceAvailable: boolean;
  shaderF16: boolean;
  maxBufferSizeMB: number | null;
  deviceMemoryGB: number | null;
  storageQuotaMB?: number | null;
  storageAvailableMB?: number | null;
  isMobile: boolean;
  supported: boolean;
  reason: string;
}

export interface LocalModelSpec {
  id: string;
  displayName: string;
  mode: Exclude<AIMode, 'fast'>;
  family: string;
  license: string;
  estimatedDownloadMB: number;
  vramRequiredMB: number;
  contextWindowSize: number;
  experimental: boolean;
  recommendedForMobile: boolean;
  description: string;
  modelUrl: string;
}

export interface LocalLLMProgress {
  status: LocalLLMStatus;
  progress: number; // 0..100
  message: string;
  activeModelId: string | null;
  errorDetail?: string | null;
}

export interface QueryUnderstandingOutput {
  intent: string;
  topics: string[];
  rewrittenQueries: string[];
  entities: {
    studentType?: 'undergraduate' | 'graduate';
    degreeType?: 'bachelor' | 'master' | 'doctor' | 'combined';
    grade?: number;
    subjectGrade?: string;
    credits?: number;
    gpa?: number;
  };
  missingSlots: string[];
  needsClarification: boolean;
  clarificationQuestion: string | null;
}

export interface GroundedExplanationOutput {
  naturalExplanation: string;
  referencedFactIds: string[];
  cautionNote: string | null;
  followUpSuggestions: string[];
}

export interface EvidenceViolation {
  rule:
    | 'INVALID_ARTICLE_ID'
    | 'UNRETRIEVED_SOURCE'
    | 'AUDIENCE_MISMATCH'
    | 'ALTERED_NUMBER'
    | 'ALTERED_PERIOD'
    | 'MISSING_CRITICAL_EXCEPTION'
    | 'DELETED_ARTICLE_USED'
    | 'USER_CONDITION_MISMATCH'
    | 'ALTERED_CALCULATION'
    | 'FABRICATED_PROCEDURE'
    | 'PROMPT_INJECTION_LEAK';
  detail: string;
}

export interface EvidenceValidationReport {
  passed: boolean;
  violations: EvidenceViolation[];
  checkedNumbers: string[];
  checkedArticleRefs: string[];
}

export interface LocalLLMMeta {
  usedLocalLLM: boolean;
  modelId: string | null;
  mode: AIMode;
  routingReason: string;
  validationPassed: boolean;
  fallbackTriggered: boolean;
  fallbackReason?: string;
  latencyMs?: number;
  naturalExplanation?: string;
  usedLLMQueryUnderstanding?: boolean;
  relevanceValidated?: boolean;
}
