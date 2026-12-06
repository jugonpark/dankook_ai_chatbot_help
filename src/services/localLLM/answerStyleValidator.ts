import type { GroundedExplanationOutput } from '../../types/localLLM';
import type { Article } from '../../types/regulation';

export interface StyleViolation {
  rule:
    | 'INTERNAL_ID_LEAK'
    | 'META_ROLE_LEAK'
    | 'PROMPT_TEMPLATE_LEAK'
    | 'THINKING_TOKEN_LEAK'
    | 'EXCESSIVE_LENGTH'
    | 'REPETITIVE_TEXT'
    | 'REGULATION_NAME_CONFUSION';
  detail: string;
}

export interface StyleValidationReport {
  passed: boolean;
  violations: StyleViolation[];
}

const INTERNAL_ID_RE = /\b(?:FACT-\d+|EXCEPTION-\d+|FOLLOWUP-\d+|DKU-\d+-\d+-\d+)/i;
const META_ROLE_RE =
  /(?:저는\s*단국대학교\s*학생|AI\s*어시스턴트입니다|제공된\s*(?:공식\s*)?근거\s*데이터에\s*따르면|VERIFIED_FACTS|시스템\s*지시|프롬프트에\s*따라)/i;
const PROMPT_TEMPLATE_RE =
  /(?:핵심\s*예외나\s*확인\s*필요\s*사항|없으면\s*null|학생에게\s*바로\s*답하는|다음에\s*도움될\s*짧은\s*후속\s*질문|JSON\s*객체\s*1개만|자연스러운\s*해요체\s*설명)/i;
const THINKING_RE = /<\/?think>|Thinking\s*Process:/i;

/**
 * Validates natural Korean expression quality, conciseness, and absence of
 * internal identifiers, meta role explanations, or regulation name confusion.
 */
export function validateAnswerStyle(params: {
  output: GroundedExplanationOutput;
  selectedArticles: Article[];
  maxChars: number;
}): StyleValidationReport {
  const { output, selectedArticles, maxChars } = params;
  const violations: StyleViolation[] = [];
  const text = `${output.naturalExplanation} ${output.cautionNote ?? ''}`.trim();

  // 1. Internal identifier exposure (FACT-1, EXCEPTION-1, DKU-2-1-2...)
  if (INTERNAL_ID_RE.test(text)) {
    violations.push({
      rule: 'INTERNAL_ID_LEAK',
      detail: '내부 데이터 식별자(FACT-1 등)가 답변 본문에 노출되었습니다.',
    });
  }

  // 2. Meta role / system prompt explanation leak
  if (META_ROLE_RE.test(text)) {
    violations.push({
      rule: 'META_ROLE_LEAK',
      detail: 'AI 역할 설명이나 메타 표현이 답변에 포함되었습니다.',
    });
  }

  // 2.5. Prompt template placeholder leak (F09: e.g., "핵심 예외나 확인 필요 사항 (없으면 null)")
  if (PROMPT_TEMPLATE_RE.test(text)) {
    violations.push({
      rule: 'PROMPT_TEMPLATE_LEAK',
      detail: '프롬프트 템플릿 안내 문구가 답변 본문에 유출되었습니다.',
    });
  }

  // 3. Thinking token leak
  if (THINKING_RE.test(text)) {
    violations.push({
      rule: 'THINKING_TOKEN_LEAK',
      detail: 'Thinking 토큰이 출력에 포함되었습니다.',
    });
  }

  // 4. Excessive verbosity for the chosen response plan
  if (output.naturalExplanation.length > maxChars) {
    violations.push({
      rule: 'EXCESSIVE_LENGTH',
      detail: `답변 길이(${output.naturalExplanation.length}자)가 목표 한도(${maxChars}자)를 초과했습니다.`,
    });
  }

  // 5. Duplicate sentence repetition
  const sentences = output.naturalExplanation
    .split(/[.!?]\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);
  const uniqueSentences = new Set(sentences);
  if (sentences.length >= 2 && uniqueSentences.size < sentences.length) {
    violations.push({
      rule: 'REPETITIVE_TEXT',
      detail: '동일한 문장이 반복되었습니다.',
    });
  }

  // 6. Regulation name confusion: e.g. calling '학칙 시행세칙 제7조' simply '학칙 제7조'
  const primary = selectedArticles[0];
  if (primary && primary.regulation_name === '학칙 시행세칙') {
    const artNum = primary.article_number;
    const wrongRefRe = new RegExp(`(?<!시행세칙\\s*)학칙\\s*${artNum}`);
    if (wrongRefRe.test(text) && !text.includes('학칙 시행세칙')) {
      violations.push({
        rule: 'REGULATION_NAME_CONFUSION',
        detail: `'학칙 시행세칙 ${artNum}'을 '학칙 ${artNum}'으로 혼동 표기했습니다.`,
      });
    }
  }
  if (primary && primary.regulation_name === '대학원 학칙 시행세칙') {
    const artNum = primary.article_number;
    const wrongRefRe = new RegExp(`(?<!시행세칙\\s*)대학원\\s*학칙\\s*${artNum}`);
    if (wrongRefRe.test(text) && !text.includes('대학원 학칙 시행세칙')) {
      violations.push({
        rule: 'REGULATION_NAME_CONFUSION',
        detail: `'대학원 학칙 시행세칙 ${artNum}'을 '대학원 학칙 ${artNum}'으로 혼동 표기했습니다.`,
      });
    }
  }

  return {
    passed: violations.length === 0,
    violations,
  };
}
