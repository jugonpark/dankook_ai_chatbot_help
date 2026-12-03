import type { ConversationIntent, DialoguePolicyAction } from '../../types/conversation';
import type { StructuredAnswer } from '../../types/regulation';

export type ResponsePlanType =
  | 'simple_eligibility'
  | 'simple_quantity'
  | 'follow_up'
  | 'standard_condition'
  | 'comparison'
  | 'complex_advice';

export interface ResponsePlan {
  planType: ResponsePlanType;
  maxTokens: number;
  maxChars: number;
  temperature: number;
  topP: number;
  lengthDirective: string;
}

/**
 * Selects optimal token budget, sampling parameters, and length/style directives
 * based on question intent and complexity (Phase 5.6 Sections 6 & 11).
 */
export function buildResponsePlan(params: {
  query: string;
  intent: ConversationIntent;
  policyAction: DialoguePolicyAction;
  answer: StructuredAnswer;
  selectedArticleCount: number;
}): ResponsePlan {
  const { query, intent, policyAction, selectedArticleCount } = params;

  if (policyAction === 'COMPARE_SYSTEMS' || intent === 'comparison') {
    return {
      planType: 'comparison',
      maxTokens: 320,
      maxChars: 520,
      temperature: 0.25,
      topP: 0.85,
      lengthDirective: '두 제도의 핵심 차이를 2~4문장으로 명확히 대비해 설명하세요.',
    };
  }

  if (
    /막학기|어떻게\s*하는\s*게\s*좋|성적.*올리|고민|추천/.test(query) ||
    selectedArticleCount >= 2 ||
    query.length >= 36
  ) {
    return {
      planType: 'complex_advice',
      maxTokens: 384,
      maxChars: 580,
      temperature: 0.3,
      topP: 0.85,
      lengthDirective:
        '학생 상황에 맞는 선택지를 근거 조항별로 정리하고 핵심 예외사항을 포함해 3~5문장으로 설명하세요.',
    };
  }

  if (policyAction === 'FOLLOW_UP_CONTEXT' || intent === 'follow_up') {
    return {
      planType: 'follow_up',
      maxTokens: 160,
      maxChars: 280,
      temperature: 0.2,
      topP: 0.85,
      lengthDirective:
        '이전 답변 내용을 반복하지 말고, 방금 물어본 세부 조건이나 예외만 1~2문장으로 바로 답하세요.',
    };
  }

  if (intent === 'eligibility' || intent === 'exception') {
    return {
      planType: 'simple_eligibility',
      maxTokens: 160,
      maxChars: 300,
      temperature: 0.2,
      topP: 0.85,
      lengthDirective:
        '가능 여부("네, 가능해요." 또는 "아니요, 어려워요.")를 첫 문장에 바로 말하고, 핵심 조건·예외를 1~2문장으로 덧붙이세요.',
    };
  }

  if (intent === 'quantity' || intent === 'deadline' || intent === 'cost') {
    return {
      planType: 'simple_quantity',
      maxTokens: 160,
      maxChars: 280,
      temperature: 0.2,
      topP: 0.85,
      lengthDirective: '정확한 수치·기간·한도부터 1~2문장으로 간결하게 답하세요.',
    };
  }

  return {
    planType: 'standard_condition',
    maxTokens: 256,
    maxChars: 420,
    temperature: 0.25,
    topP: 0.85,
    lengthDirective: '핵심 조건과 중요한 예외사항만 2~3문장으로 자연스럽게 설명하세요.',
  };
}
