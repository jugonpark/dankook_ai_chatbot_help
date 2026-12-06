import type { QueryUnderstandingResult } from '../../types/conversation';
import type { GroundedExplanationOutput } from '../../types/localLLM';
import type { Article } from '../../types/regulation';

export type RelevanceViolationRule =
  | 'DIRECT_ANSWER_MISSING'
  | 'REQUESTED_FACT_MISSING'
  | 'MULTI_QUESTION_OMISSION'
  | 'CLAIM_EVIDENCE_MISMATCH'
  | 'NUMERIC_OPERATOR_MISMATCH'
  | 'CONTEXT_CONTAMINATION'
  | 'UNGROUNDED_RECOMMENDATION';

export interface RelevanceViolation {
  rule: RelevanceViolationRule;
  detail: string;
}

export interface AnswerRelevanceReport {
  passed: boolean;
  violations: RelevanceViolation[];
}

const COMPARATOR_RE = /(\d+(?:\.\d+)?)\s*(학점|학기|년|회|번|일|주|명|%|분)?\s*(이상|이하|초과|미만|이내)/g;
const UNGROUNDED_ADVICE_RE = /(?:무조건\s*신청하세요|반드시\s*승인됩니다|100%\s*가능합니다|걱정\s*마시고\s*제출하시면\s*됩니다)/;

function extractNumericComparators(text: string): Array<{ num: string; unit: string; op: string }> {
  const out: Array<{ num: string; unit: string; op: string }> = [];
  for (const m of text.matchAll(COMPARATOR_RE)) {
    out.push({ num: m[1], unit: m[2] ?? '', op: m[3] });
  }
  return out;
}

function areOppositeOperators(a: string, b: string): boolean {
  const pairs: Array<[string, string]> = [
    ['이상', '미만'],
    ['이하', '초과'],
    ['이상', '이하'],
    ['초과', '미만'],
  ];
  return pairs.some(([x, y]) => (a === x && b === y) || (a === y && b === x));
}

/**
 * 7-point AnswerRelevanceValidator (P0 Section 8):
 * Verifies that the generated answer actually answers the user's question,
 * preserves requested facts & multi-question coverage, aligns numeric operators
 * (이상/이하/초과/미만) with official evidence, avoids prior-turn contamination,
 * and does not make ungrounded guarantees.
 */
export function validateAnswerRelevance(params: {
  query: string;
  answerText: string;
  understanding?: QueryUnderstandingResult;
  providedArticles: Article[];
  providedEvidenceTexts?: string[];
  previousTopicLabel?: string | null;
  topicSwitched?: boolean;
  subQueries?: string[];
}): AnswerRelevanceReport {
  const {
    query,
    answerText,
    understanding,
    providedArticles,
    providedEvidenceTexts = [],
    previousTopicLabel = null,
    topicSwitched = false,
    subQueries = [],
  } = params;

  const violations: RelevanceViolation[] = [];
  const text = answerText.trim();

  const groundTruth = [
    ...providedArticles.map(
      (a) =>
        `${a.regulation_name} ${a.article_number} ${a.article_title} ${a.summary} ${a.display_text} ${a.conditions.join(' ')} ${a.exceptions.join(' ')}`
    ),
    ...providedEvidenceTexts,
  ].join(' ');

  // 1. Direct answer check for yes/no questions
  if (understanding?.requestedAnswer === 'yes_no') {
    const hasDirectVerdict =
      /네,|아니요|가능합니다|가능해요|불가|어렵습니다|안\s*됩니다|할\s*수\s*있|할\s*수\s*없|포함됩니다|제외됩니다|제한|인정됩니다|부여되지\s*않|확인해야|확인이\s*필요|확인할\s*수\s*없/.test(
        text
      );
    if (!hasDirectVerdict) {
      violations.push({
        rule: 'DIRECT_ANSWER_MISSING',
        detail: '가능 여부 질문에 대한 명확한 결론(가능/불가/조건부)이 포함되지 않았습니다.',
      });
    }
  }

  // 2. Requested key facts check
  if (understanding) {
    for (const fact of understanding.requestedFacts) {
      if (fact.includes('A+') && !/a\+|최대\s*a|a\s*\(4\.0\)|a\s*이하/i.test(text)) {
        violations.push({
          rule: 'REQUESTED_FACT_MISSING',
          detail: '질문에서 요청한 A+ 취득 가능 여부(최대 A 이하 기준)가 누락되었습니다.',
        });
      }
      if (fact.includes('신청 기한') && !/이내|기한|기간|까지|\d+일/.test(text)) {
        violations.push({
          rule: 'REQUESTED_FACT_MISSING',
          detail: '질문에서 요청한 신청 기한 정보가 누락되었습니다.',
        });
      }
      if (fact.includes('증빙서류') && /영수증/.test(query) && !/진단서|진료확인서|입원확인서|영수증/.test(text)) {
        violations.push({
          rule: 'REQUESTED_FACT_MISSING',
          detail: '질문에서 요청한 영수증/진단서 증빙서류 기준이 누락되었습니다.',
        });
      }
    }
  }

  // 3. Multi-question completeness check
  if (subQueries.length >= 2) {
    const hasMultiPart = /①|②|첫째|둘째|또한|한편|\n/.test(text) || text.length >= 80;
    if (!hasMultiPart) {
      violations.push({
        rule: 'MULTI_QUESTION_OMISSION',
        detail: '복합 질문의 일부 항목이 누락된 것으로 보입니다.',
      });
    }
  }

  // 4. Claim-evidence polarity alignment (same-sentence check so sentence 2 "재학 중에만 가능" doesn't false-positive!)
  if (
    understanding?.explicitConstraints.some((c) => c.includes('졸업유예')) &&
    /유예자.*불가|유예자.*불허|유예.*제외/.test(groundTruth) &&
    /졸업유예[^.?!]*가능합니다|유예자도[^.?!]*가능/.test(text)
  ) {
    violations.push({
      rule: 'CLAIM_EVIDENCE_MISMATCH',
      detail: '공식 근거는 학사학위취득유예자 불가이나 답변이 가능하다고 주장했습니다.',
    });
  }
  if (
    /a\+/i.test(query) &&
    /최대\s*a\s*이하|a\s*이하/i.test(groundTruth) &&
    /a\+[^.?!]*(?:가능합니다|받을\s*수\s*있)/i.test(text) &&
    !/받을\s*수\s*없/.test(text)
  ) {
    violations.push({
      rule: 'CLAIM_EVIDENCE_MISMATCH',
      detail: '공식 근거는 최대 A 이하이나 답변이 A+ 취득이 가능하다고 주장했습니다.',
    });
  }
  // F09: Required-document polarity contradiction (e.g., claiming "진단서 없이도 신청 가능" or "영수증만으로 가능"
  // when evidence requires 진단서/진료확인서/입원확인서 — while STILL allowing valid substitute mention like 진료확인서/입원확인서)
  if (/진단서|진료확인서|입원확인서/.test(groundTruth)) {
    const sentences = text.split(/[.!?\n]/);
    for (const s of sentences) {
      const claimsWithoutCert =
        /진단서\s*없이(?:도)?[^.?!]*(?:신청\s*가능|공결\s*가능|인정\s*가능|가능합|가능하|가능해)/.test(s) &&
        !/(?:진료확인서|입원확인서|대신|대체)/.test(s);
      const claimsReceiptOnlyEnough =
        /영수증\s*만(?:으로)?(?:도)?[^.?!]*(?:신청\s*가능|공결\s*가능|인정\s*가능|가능합|충분)/.test(s) &&
        !/(?:어렵|불가|없|안\s*됨|안\s*됩|부족|함께)/.test(s);
      if (claimsWithoutCert || claimsReceiptOnlyEnough) {
        violations.push({
          rule: 'CLAIM_EVIDENCE_MISMATCH',
          detail: '필수 증빙서류(진단서·진료확인서·입원확인서 등) 요건과 모순되는 주장이 포함되었습니다.',
        });
        break;
      }
    }
  }

  // 5. Numeric subject, unit, and comparison operator (이상/이하/초과/미만) integrity check
  const answerComparators = extractNumericComparators(text);
  const truthComparators = extractNumericComparators(groundTruth);
  for (const ac of answerComparators) {
    const sameNumAndUnitInTruth = truthComparators.filter(
      (tc) => tc.num === ac.num && (tc.unit === ac.unit || !tc.unit || !ac.unit)
    );
    if (sameNumAndUnitInTruth.length > 0) {
      const exactOpMatch = sameNumAndUnitInTruth.some((tc) => tc.op === ac.op);
      const oppositeMatch = sameNumAndUnitInTruth.some((tc) => areOppositeOperators(tc.op, ac.op));
      if (!exactOpMatch && oppositeMatch) {
        violations.push({
          rule: 'NUMERIC_OPERATOR_MISMATCH',
          detail: `수치 조건 부등호가 원문 근거와 반대입니다(${ac.num}${ac.unit} ${ac.op}).`,
        });
      }
    }
  }

  // 6. Prior-turn context contamination check on explicit topic switch
  if (topicSwitched && previousTopicLabel) {
    const prevKey = previousTopicLabel.split(/[\s(]/)[0];
    if (
      prevKey.length >= 2 &&
      !query.includes(prevKey) &&
      !groundTruth.includes(prevKey) &&
      text.includes(prevKey)
    ) {
      violations.push({
        rule: 'CONTEXT_CONTAMINATION',
        detail: `주제가 전환되었는데 이전 대화 주제(${prevKey})가 답변에 혼입되었습니다.`,
      });
    }
  }

  // 7. Ungrounded guarantee / recommendation check
  if (UNGROUNDED_ADVICE_RE.test(text)) {
    violations.push({
      rule: 'UNGROUNDED_RECOMMENDATION',
      detail: '근거 없는 단정적 보장 또는 권고 표현이 포함되었습니다.',
    });
  }

  return {
    passed: violations.length === 0,
    violations,
  };
}

/** Convenience wrapper for Local LLM JSON output validation. */
export function validateLLMOutputRelevance(params: {
  query: string;
  output: GroundedExplanationOutput;
  understanding?: QueryUnderstandingResult;
  providedArticles: Article[];
  providedEvidenceTexts?: string[];
  previousTopicLabel?: string | null;
  topicSwitched?: boolean;
}): AnswerRelevanceReport {
  return validateAnswerRelevance({
    query: params.query,
    answerText: `${params.output.naturalExplanation} ${params.output.cautionNote ?? ''}`.trim(),
    understanding: params.understanding,
    providedArticles: params.providedArticles,
    providedEvidenceTexts: params.providedEvidenceTexts,
    previousTopicLabel: params.previousTopicLabel,
    topicSwitched: params.topicSwitched,
  });
}
