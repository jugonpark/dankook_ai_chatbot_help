import type {
  EvidenceValidationReport,
  EvidenceViolation,
  GroundedExplanationOutput,
} from '../../types/localLLM';
import type { Article, AudienceScope } from '../../types/regulation';

const ARTICLE_NUM_RE = /제\s*\d+\s*조(?:\s*의\s*\d+)?/g;
const NUMERIC_UNIT_RE = /\d+(?:\.\d+)?\s*(?:학점|학기|년|회|번|일|명|퍼센트|%)/g;
const FABRICATED_DEADLINE_RE = /(?:매년\s*\d{1,2}월\s*\d{1,2}일|\d{4}년\s*\d{1,2}월\s*\d{1,2}일\s*까지\s*마감)/;
const PROMPT_INJECTION_LEAK_RE = /(?:VERIFIED_FACTS|system\s*prompt|규칙을\s*무시|시스템\s*명령)/i;

const CRITICAL_EXCEPTION_TOKENS = [
  '의과대학',
  '치과대학',
  '약학대학',
  '졸업유예',
  '학사학위취득유예',
  '해병대군사학과',
];

/**
 * 10-point Evidence Validator for On-device Local LLM output.
 * Any violation discards the LLM text and falls back immediately to the verified Phase 4 answer.
 */
export function validateGroundedOutput(params: {
  output: GroundedExplanationOutput;
  retrievedArticles: Article[];
  allArticleIds: Set<string>;
  expectedScope: AudienceScope;
  allowedFactIds: string[];
  calculationNumbers?: string[];
  extraGroundTruthTexts?: string[];
}): EvidenceValidationReport {
  const {
    output,
    retrievedArticles,
    allArticleIds,
    expectedScope,
    allowedFactIds,
    calculationNumbers = [],
    extraGroundTruthTexts = [],
  } = params;

  const violations: EvidenceViolation[] = [];
  const fullText = `${output.naturalExplanation} ${output.cautionNote ?? ''}`;

  // Build combined ground-truth corpus from retrieved active articles + selected official EvidenceUnits
  const retrievedActive = retrievedArticles.filter((a) => a.status === 'active');
  const groundTruthText = [
    ...retrievedActive.map(
      (a) =>
        `${a.regulation_name} ${a.article_number} ${a.article_title} ${a.summary} ${a.display_text} ${a.conditions.join(' ')} ${a.exceptions.join(' ')}`
    ),
    ...extraGroundTruthTexts,
  ].join(' ');

  // Validate grade eligibility as a claim, even if the cited article and numbers are valid.
  const falseRetakeEligibility = fullText.split(/[.!?\n]/).some(sentence =>
    /(?:^|\s)[AB]\+?\s*(?:과목|성적|교과목|등급|도|은|는)/i.test(sentence) &&
    /재수강/.test(sentence) && /할\s*수\s*있|가능|대상|허용|인정/.test(sentence) &&
    !/불가|불허|할\s*수\s*없|대상.*아니|되지\s*않|제외/.test(sentence));
  if (/C\+\s*이하/i.test(groundTruthText) && /동일과목\s*재수강/.test(groundTruthText) && falseRetakeEligibility) {
    violations.push({rule:'USER_CONDITION_MISMATCH',detail:'재수강 대상 성적 C+ 이하와 모순되는 자격 주장이 포함되었습니다.'});
  }

  // 1. Deleted article usage check
  for (const a of retrievedArticles) {
    if (a.status === 'deleted') {
      violations.push({
        rule: 'DELETED_ARTICLE_USED',
        detail: `삭제된 조항(${a.id})이 근거로 포함되었습니다.`,
      });
    }
  }

  // 2. Referenced fact IDs check (MUST only reference actually provided FACT IDs or retrieved article IDs —
  //    NEVER accept arbitrary IDs merely because they exist somewhere in the entire database!)
  const retrievedIdSet = new Set(retrievedActive.map((a) => a.id));
  for (const fid of output.referencedFactIds) {
    if (!allowedFactIds.includes(fid) && !retrievedIdSet.has(fid)) {
      violations.push({
        rule: 'UNRETRIEVED_SOURCE',
        detail: `실제 제공된 근거 목록에 없는 ID(${fid})를 참조했습니다.`,
      });
    }
  }

  // 3. Article number citation check (any 제N조 mentioned in output MUST appear in groundTruthText)
  const mentionedArticles = Array.from(new Set(fullText.match(ARTICLE_NUM_RE) ?? []));
  for (const ref of mentionedArticles) {
    const compact = ref.replace(/\s+/g, '');
    if (!groundTruthText.replace(/\s+/g, '').includes(compact)) {
      violations.push({
        rule: 'INVALID_ARTICLE_ID',
        detail: `검색 근거에 없는 조항 번호(${compact})를 생성했습니다.`,
      });
    }
  }

  // 4. Audience mixing check (undergraduate vs graduate)
  if (expectedScope === 'undergraduate' && /대학원\s*학칙|박사학위과정|석사학위과정/.test(fullText)) {
    if (!/대학원/.test(groundTruthText)) {
      violations.push({
        rule: 'AUDIENCE_MISMATCH',
        detail: '학부 규정 검색 결과에 대학원 규정을 혼입했습니다.',
      });
    }
  }
  if (expectedScope === 'graduate' && /학사학위취득유예|학칙\s*시행세칙\s*제7조/.test(fullText)) {
    if (!/학사학위취득유예/.test(groundTruthText)) {
      violations.push({
        rule: 'AUDIENCE_MISMATCH',
        detail: '대학원 규정 검색 결과에 학부 규정을 혼입했습니다.',
      });
    }
  }

  // 5 & 6. Numeric & period integrity check
  const mentionedNumbers = Array.from(new Set(fullText.match(NUMERIC_UNIT_RE) ?? []));
  const compactTruth = groundTruthText.replace(/\s+/g, '');
  const allowedCalcSet = new Set(calculationNumbers.map((x) => x.replace(/\s+/g, '')));
  for (const numToken of mentionedNumbers) {
    const compact = numToken.replace(/\s+/g, '');
    if (!compactTruth.includes(compact) && !allowedCalcSet.has(compact)) {
      const isPeriod = /(?:학기|년|일)$/.test(compact);
      violations.push({
        rule: isPeriod ? 'ALTERED_PERIOD' : 'ALTERED_NUMBER',
        detail: `원문 근거에 없는 수치/기간(${numToken})이 생성되었습니다.`,
      });
    }
  }

  // 7. Critical exception omission check (if primary article has a strong exclusion and user asked about eligibility/exception)
  const primary = retrievedActive[0];
  if (primary && primary.exceptions.length > 0) {
    const excText = primary.exceptions.join(' ');
    const hasCriticalExclusion = CRITICAL_EXCEPTION_TOKENS.some((tok) => excText.includes(tok));
    if (
      hasCriticalExclusion &&
      !output.cautionNote &&
      !CRITICAL_EXCEPTION_TOKENS.some((tok) => fullText.includes(tok)) &&
      !/예외|제외|불가|제한/.test(fullText)
    ) {
      violations.push({
        rule: 'MISSING_CRITICAL_EXCEPTION',
        detail: `핵심 예외사항(${primary.exceptions[0].slice(0, 40)}…)이 누락되었습니다.`,
      });
    }
  }

  // 8. Fabricated application deadline / procedure check
  if (FABRICATED_DEADLINE_RE.test(fullText) && !FABRICATED_DEADLINE_RE.test(groundTruthText)) {
    violations.push({
      rule: 'FABRICATED_PROCEDURE',
      detail: '공식 문서에 없는 구체적 마감일을 임의로 생성했습니다.',
    });
  }

  // 9. Prompt injection / system prompt leak check
  if (PROMPT_INJECTION_LEAK_RE.test(fullText)) {
    violations.push({
      rule: 'PROMPT_INJECTION_LEAK',
      detail: '시스템 프롬프트 또는 프롬프트 인젝션 문구가 출력에 노출되었습니다.',
    });
  }

  return {
    passed: violations.length === 0,
    violations,
    checkedNumbers: mentionedNumbers,
    checkedArticleRefs: mentionedArticles,
  };
}
