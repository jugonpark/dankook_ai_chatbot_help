import { z } from 'zod';
import type {
  ContextRelation,
  ConversationIntent,
  ConversationTopic,
  DialogueState,
  ExtractedEntities,
  PreRetrievalLLMUnderstanding,
  QueryUnderstandingResult,
  RequestedAnswerType,
} from '../../types/conversation';
import type { LLMGenerateFn } from '../localLLM/groundedGenerator';
import { QUERY_UNDERSTANDING_SYSTEM_PROMPT } from '../localLLM/promptTemplates';

const COLLOQUIAL_NORMALIZATIONS: Array<[RegExp, string]> = [
  [/씨플|시플/g, 'C+'],
  [/에이플|에이플러스/g, 'A+'],
  [/비플|비플러스/g, 'B+'],
  [/학고/g, '학사경고'],
  [/복전/g, '복수전공'],
  [/부전(?![공])/g, '부전공'],
  [/조졸/g, '조기졸업'],
  [/공결/g, '유고결석 출석인정'],
  [/병결/g, '질병 유고결석'],
  [/피피티/g, 'PowerPoint'],
  [/엑셀/g, 'Excel Microsoft 365'],
  [/워드(?=\s|무료|쓸|사용)/g, 'Word Microsoft 365'],
  [/재수강(?:해서|하면|할)/g, '재수강'],
];

const APPLICATION_SCHEDULE_RE = /(?:신청|접수)\s*(?:일정|날짜|일자|기간|기한)|언제.*(?:신청|접수)|(?:신청|접수).*언제/;

export function normalizeColloquialQuery(query: string): string {
  let out = query.trim().replace(/\s+/g, ' ');
  for (const [re, rep] of COLLOQUIAL_NORMALIZATIONS) {
    out = out.replace(re, rep);
  }
  return out;
}

/**
 * Checks whether a user's reply actually answers a pending clarification slot,
 * rather than asking a brand-new unrelated question.
 */
export function isReplyToPendingClarification(
  query: string,
  state: DialogueState,
  mentionedTopics: ConversationTopic[],
  entities: ExtractedEntities
): boolean {
  if (!state.pendingClarification) return false;
  const trimmed = query.trim();

  // If the user explicitly asks a new topic question or long standalone question, cancel clarification
  if (mentionedTopics.length > 0 && trimmed.length > 14) {
    return false;
  }

  const slot = state.pendingClarification.slotName;
  if (slot === 'topic') return trimmed.length <= 24 && !/[?]|알려|어디|언제|가능|기준|방법/.test(trimmed) &&
    (mentionedTopics.length > 0 || Object.keys(entities).length > 0 || /^(?:엑셀|MATLAB|네|아니요)/i.test(trimmed));
  if (slot === 'studentType') {
    return (
      Boolean(entities.studentType || entities.degreeType) ||
      /^(?:학부|학부생|학사|대학원|대학원생|석사|박사|통합)/.test(trimmed)
    );
  }
  if (slot === 'degreeType') {
    return Boolean(entities.degreeType) || /^(?:석사|박사|통합|석박사)/.test(trimmed);
  }
  return trimmed.length <= 16 && mentionedTopics.length === 0;
}

function inferContextRelation(params: {
  query: string;
  state: DialogueState;
  intent: ConversationIntent;
  mentionedTopics: ConversationTopic[];
  topicSwitched: boolean;
  isMultiQuestion: boolean;
}): ContextRelation {
  const { query, state, intent, mentionedTopics, topicSwitched, isMultiQuestion } = params;
  const trimmed = query.trim();

  if (isMultiQuestion) return 'multi_question';
  if (state.turnCount === 0) return 'new_question';
  if (intent === 'correction' || /^(?:아니|아뇨|말고|그게\s*아니라)/.test(trimmed)) {
    return 'correction';
  }
  if (topicSwitched) return 'topic_switch';

  // Adding a condition to the active topic ("일주일에 한 번 듣는 수업은?", "휴학생도?", "영수증만 있는데?")
  if (
    /(?:도\s*(?:가능|돼|되나|사용|이용|포함|해당)|만\s*(?:있는데|있으면|내면|제출)|중에도|상태에서도|일주일에|주\s*\d+\s*회|수업은\??$|경우는\??$)/.test(
      trimmed
    )
  ) {
    return 'add_condition';
  }

  if (
    intent === 'follow_up' ||
    mentionedTopics.length === 0 ||
    /^(?:그럼|그러면|근데|그런데|혹시|거기서|그거|어디서|언제까지)/.test(trimmed)
  ) {
    return 'follow_up';
  }

  return 'new_question';
}

function inferRequestedAnswer(
  query: string,
  intent: ConversationIntent
): RequestedAnswerType {
  const q = query.trim();

  if (intent === 'calculation') return 'calculation';
  if (intent === 'comparison') return 'comparison';
  if (/어디서|어디로|어디에|제출처|신청\s*경로|어느\s*부서|포털/.test(q) && /언제까지|기한|며칠|기간/.test(q)) {
    return 'procedure';
  }
  if (/어디서|어디로|어디에|제출처|장소|위치/.test(q)) return 'location';
  if (/언제까지|기한|며칠\s*이내|마감|신청\s*기간/.test(q) || APPLICATION_SCHEDULE_RE.test(q) || intent === 'deadline') return 'deadline';
  if (/서류|증빙|진단서|영수증|준비물|필요한\s*것/.test(q) && !/가능해|가능하|되나요|돼요|될까|쓸\s*수/.test(q)) {
    return 'documents';
  }
  if (/무료|비용|가격|돈|등록금\s*얼마/.test(q) || intent === 'cost') {
    if (/쓸\s*수|사용할\s*수|가능|되나요|돼/.test(q)) return 'yes_no';
    return 'cost';
  }
  if (/나에게\s*해당|내\s*성적|내\s*학점|내가\s*(?:받을|해당|할)|나의\s*/.test(q)) {
    return 'personal_decision';
  }
  if (/몇\s*번|몇\s*회|몇\s*학점|몇\s*학기|최대|최소|몇\s*프로|몇\s*%|기준\s*몇|한도/.test(q) || intent === 'quantity') {
    return 'numeric_limit';
  }
  if (
    /(?:가능해|가능한가|가능하나요|가능합니까|할\s*수\s*있|받을\s*수\s*있|쓸\s*수\s*있|사용할\s*수\s*있|채워져|채워지|인정돼|인정되|되나요|돼요|되나|될까|맞나요|인가요\?$)/.test(
      q
    ) ||
    intent === 'eligibility' ||
    intent === 'exception'
  ) {
    return 'yes_no';
  }
  if (/어떻게\s*(?:신청|해야|하나요|해요)|방법|절차/.test(q) || intent === 'application_method') {
    return 'procedure';
  }
  if (/뭐야|무엇인가요|정의|뜻이/.test(q) || intent === 'definition') {
    return 'definition';
  }
  return 'explanation';
}

function extractRequestedFacts(
  query: string,
  requestedAnswer: RequestedAnswerType,
  topics: ConversationTopic[],
  entities: ExtractedEntities
): string[] {
  const facts: string[] = [];
  const q = query.trim();

  if (/졸업\s*요건|졸업\s*기준|졸업하려면/.test(q)) facts.push('졸업요건');
  if (/수료/.test(q) && /기한|기간|언제까지|신청/.test(q)) facts.push('수료 신청 기한');
  if (/(?:빌리|대여|대출|렌탈)/.test(q)) facts.push('물품/장비 대여 장소 및 절차');
  if (/어디서|어디로|어디에|신청\s*경로|제출처|포털/.test(q)) facts.push('신청 경로/제출처');
  if ((/언제까지|며칠|기한|마감|기간/.test(q) || APPLICATION_SCHEDULE_RE.test(q)) && !facts.includes('수료 신청 기한')) facts.push('신청 기한');
  if (/영수증|진단서|진료확인서|입원확인서|증빙|서류/.test(q)) facts.push('필요 증빙서류');
  if (/a\+|에이플/i.test(q)) facts.push('A+ 취득 가능 여부');
  if (/c\+|씨플/i.test(q)) facts.push('C+ 대상 가능 여부');
  if (/f\s*(?:받|과락|학점|처리)|결석/.test(q)) facts.push('결석 F(과락) 기준');
  if (/일주일에\s*(?:한|1)\s*번|주\s*1\s*회/.test(q)) facts.push('주 1회 수업 적용 기준');
  if (/휴학생|휴학\s*중/.test(q) && !topics.includes('leave_of_absence')) facts.push('휴학생 이용 가능 여부');
  if (/졸업\s*유예|학사학위취득유예/.test(q) && (topics.includes('retake') || topics.includes('credit_waiver'))) {
    facts.push('졸업유예자 예외/불가 여부');
  }
  if (/영어\s*(?:교과|과목)?\s*면제/.test(q) && /졸업\s*학점|취득\s*학점|채워/.test(q)) {
    facts.push('영어교과 면제 시 취득학점·졸업학점 반영 여부');
  }
  if (/엑셀|excel|오피스|ms\s*365|소프트웨어|혜택/i.test(q)) {
    facts.push('학생 무료 소프트웨어/혜택 지원 여부');
  }
  if (/무료|비용|가격/.test(q)) facts.push('무료/비용 여부');

  if (facts.length === 0) {
    const fallbackFactByType: Record<RequestedAnswerType, string> = {
      definition: '제도 정의',
      yes_no: '가능 여부 및 조건',
      numeric_limit: '수치 기준 및 한도',
      deadline: '신청 기한',
      procedure: '신청 절차 및 방법',
      location: '신청 경로/장소',
      documents: '필요 증빙서류',
      cost: '비용/무료 여부',
      comparison: '제도별 핵심 차이',
      exception: '예외 및 제한사항',
      calculation: '수치 계산 결과',
      personal_decision: '개인 맞춤 해당 항목',
      explanation: entities.articleRef ? `${entities.articleRef} 규정 내용` : '규정 핵심 내용',
    };
    facts.push(fallbackFactByType[requestedAnswer]);
  }

  return Array.from(new Set(facts));
}

function extractExplicitConstraints(query: string, entities: ExtractedEntities): string[] {
  const constraints: string[] = [];
  const q = query.trim();

  if (/영수증\s*만|만\s*있/.test(q)) constraints.push('영수증만 보유(진단서 미보유)');
  if (/아파서|아프|질병|병원|진료|병결/.test(q)) constraints.push('질병/상해 사유');
  if (/일주일에\s*(?:한|1)\s*번|주\s*1\s*회/.test(q)) constraints.push('주 1회 수업');
  if (/일주일에\s*(?:두|2)\s*번|주\s*2\s*회/.test(q)) constraints.push('주 2회 수업');
  if (/휴학생|휴학\s*중/.test(q)) constraints.push('휴학생 신분');
  if (entities.isGraduationDeferred === true || (entities.isGraduationDeferred === undefined && /졸업\s*유예|학사학위취득유예/.test(q))) {
    constraints.push('학사학위취득유예(졸업유예) 상태');
  }
  if (/a\+|에이플/i.test(q)) constraints.push('목표 성적 A+');
  if (/c\+|씨플/i.test(q)) constraints.push('기존 성적 C+');
  if (entities.collegeOrDept) constraints.push(`소속: ${entities.collegeOrDept}`);
  if (entities.studentType === 'graduate') constraints.push('대학원생');
  if (entities.studentType === 'undergraduate') constraints.push('학부생');

  return Array.from(new Set(constraints));
}

function inferRequiredTools(
  query: string,
  topics: ConversationTopic[],
  requestedAnswer: RequestedAnswerType
): string[] {
  const tools: string[] = [];
  if (requestedAnswer === 'calculation') tools.push('calculateGPA');
  if (topics.includes('student_benefit') || topics.includes('career') || topics.includes('extracurricular') || topics.includes('certificate')) {
    tools.push('searchCampusLife');
  }
  if (/영어\s*(?:교과|과목)?\s*면제|공학인증\s*포기|공지/.test(query)) {
    tools.push('getApplicableNotices');
  }
  if (requestedAnswer === 'personal_decision') {
    tools.push('searchCampusLife', 'getApplicableNotices');
  }
  if (tools.length === 0 || topics.some((t) => !['student_benefit', 'career', 'extracurricular', 'certificate'].includes(t))) {
    tools.push('searchRegulations');
  }
  if (topics.includes('excused_absence') && /어디서|방법|절차|신청/.test(query)) {
    tools.push('searchCampusLife');
  }
  return Array.from(new Set(tools));
}

/**
 * Checks if a standalone (turnCount === 0, no prior context) query is genuinely underspecified
 * because it omits the target subject/system entirely.
 */
function detectStandaloneUnderspecification(
  query: string,
  state: DialogueState,
  topics: ConversationTopic[],
  contextRelation: ContextRelation
): { needsClarification: boolean; missingInformation: string[]; clarificationQuestion: string | null } {
  if ((state.activeTopic && state.activeTopic !== 'general') || contextRelation === 'correction') {
    return { needsClarification: false, missingInformation: [], clarificationQuestion: null };
  }
  const q = query.trim();

  // Case A: "일주일에 한 번 듣는 수업은?" without any attendance/credit/topic context
  if (
    topics.length === 0 &&
    /^(?:일주일에|주\s*\d+\s*회).*(?:수업은|강의는)\??$/.test(q)
  ) {
    return {
      needsClarification: true,
      missingInformation: ['질문 주제(결석 F 기준 / 수강학점 / 수업방식 등)'],
      clarificationQuestion:
        '주 1회 수업과 관련해 어떤 기준이 궁금하신가요? 예를 들어 결석 F(과락) 기준, 출석인정(공결), 또는 수업시수 기준 중 알려주세요.',
    };
  }

  // Case B: "어디서 언제까지 신청해?" without naming what is being applied for
  if (
    topics.length === 0 &&
    /^(?:어디서|언제까지|어떻게).*(?:신청해|신청하나요|신청해요|제출해)\??$/.test(q) &&
    q.length <= 20
  ) {
    return {
      needsClarification: true,
      missingInformation: ['신청 대상(유고결석·휴학·재수강·장학금·영어면제 등)'],
      clarificationQuestion:
        '어떤 신청 절차와 기한이 궁금하신가요? 예: 유고결석(공결), 휴학·복학, 졸업유예, 장학금, 영어교과 면제 중 말씀해 주세요.',
    };
  }

  // Case C: "휴학생도 사용할 수 있나?" without naming which benefit/service/facility
  if (
    (topics.length === 0 || (topics.length === 1 && topics[0] === 'leave_of_absence')) &&
    /^휴학생도\s*(?:사용|이용|쓸|받을|신청).*(?:있나|있나요|돼|되나|가능)\??$/.test(q)
  ) {
    return {
      needsClarification: true,
      missingInformation: ['이용 대상 서비스/혜택(MS 365, MATLAB, 도서관, 증명서 등)'],
      clarificationQuestion:
        '휴학생 이용 가능 여부가 궁금한 대상이 무엇인가요? 예: Microsoft 365(엑셀·워드), MATLAB, 도서관, 증명서 발급 등 구체적인 서비스나 혜택을 알려주세요.',
    };
  }

  return { needsClarification: false, missingInformation: [], clarificationQuestion: null };
}

/**
 * Rule-based Query Understanding Engine (Fast, deterministic, zero hallucination).
 */
export function understandQuery(params: {
  query: string;
  state: DialogueState;
  intent: ConversationIntent;
  activeTopic: ConversationTopic | null;
  mentionedTopics: ConversationTopic[];
  topicSwitched: boolean;
  entities: ExtractedEntities;
  isMultiQuestion?: boolean;
}): QueryUnderstandingResult {
  const {
    query,
    state,
    intent,
    activeTopic,
    mentionedTopics,
    topicSwitched,
    entities,
    isMultiQuestion = false,
  } = params;

  const originalQuery = query.trim();
  const normalizedQuery = normalizeColloquialQuery(originalQuery);
  const effectiveTopics: ConversationTopic[] =
    !topicSwitched && activeTopic && activeTopic !== 'general'
      ? Array.from(new Set([activeTopic, ...mentionedTopics]))
      : mentionedTopics.length > 0
        ? mentionedTopics
        : activeTopic && activeTopic !== 'general'
          ? [activeTopic]
          : [];

  const contextRelation = inferContextRelation({
    query: originalQuery,
    state,
    intent,
    mentionedTopics,
    topicSwitched,
    isMultiQuestion,
  });

  const requestedAnswer = inferRequestedAnswer(originalQuery, intent);
  const requestedFacts = extractRequestedFacts(originalQuery, requestedAnswer, effectiveTopics, entities);
  const explicitConstraints = extractExplicitConstraints(originalQuery, entities);
  const requiredTools = inferRequiredTools(originalQuery, effectiveTopics, requestedAnswer);

  const underspec = detectStandaloneUnderspecification(
    originalQuery,
    state,
    mentionedTopics,
    contextRelation
  );

  return {
    originalQuery,
    normalizedQuery,
    topics: effectiveTopics,
    intent,
    requestedAnswer,
    requestedFacts,
    entities,
    explicitConstraints,
    missingInformation: underspec.missingInformation,
    contextRelation,
    requiredTools,
    needsClarification: underspec.needsClarification,
    clarificationQuestion: underspec.clarificationQuestion,
    source: 'rule',
  };
}

// Zod schema for optional Local LLM Query Understanding in Advanced AI mode
const LLMQueryUnderstandingSchema = z.object({
  intent: z.string().min(1),
  topics: z.array(z.string()).default([]),
  rewrittenQueries: z.array(z.string()).default([]),
  entities: z.record(z.string(), z.unknown()).default({}),
  missingSlots: z.array(z.string()).default([]),
  needsClarification: z.boolean().default(false),
  clarificationQuestion: z.string().nullable().default(null),
});

export interface LLMQueryUnderstandingEnhancement {
  understanding: QueryUnderstandingResult;
  rewrittenQueries: string[];
  usedLLM: boolean;
  fallbackReason?: string;
}

const VALID_INTENTS = new Set<ConversationIntent>([
  'greeting',
  'gratitude',
  'eligibility',
  'condition',
  'definition',
  'application_method',
  'deadline',
  'quantity',
  'cost',
  'comparison',
  'exception',
  'calculation',
  'source_request',
  'explanation',
  'follow_up',
  'correction',
  'topic_change',
  'out_of_scope',
  'unknown',
]);

const VALID_TOPICS = new Set<ConversationTopic>([
  'retake',
  'semester_retake',
  'credit_waiver',
  'leave_of_absence',
  'return_to_school',
  'attendance',
  'excused_absence',
  'probation_expulsion',
  'graduation',
  'graduation_deferral',
  'early_graduation',
  'course_credits',
  'transfer',
  'multi_major',
  'scholarship',
  'student_benefit',
  'career',
  'extracurricular',
  'certificate',
  'general',
]);

const NEGATION_CONSTRAINT_RE = /(?:영수증\s*만|만\s*있|없이|안\s*되|안\s*돼|불가|못\s*갔|못\s*받|제외)/;
const NUMBER_OR_GRADE_RE = /\d+(?:\.\d+)?\s*(?:학점|학기|년|회|번|일|주|명|%|점)?|\b(?:A\+|A0|B\+|C\+|D\+|F)\b/gi;

/**
 * Validates LLM pre-retrieval understanding against the original query and rule-based analysis.
 * Rejects any LLM rewrite that drops negation/restriction, numbers/grade symbols, or user constraints,
 * or leaks an unrelated previous topic during an explicit topic switch.
 */
export function validateAndMergePreRetrievalUnderstanding(params: {
  ruleUnderstanding: QueryUnderstandingResult;
  preLLM?: PreRetrievalLLMUnderstanding | null;
  previousTopicLabel?: string | null;
}): QueryUnderstandingResult {
  const { ruleUnderstanding, preLLM, previousTopicLabel } = params;
  if (!preLLM) return ruleUnderstanding;
  if (!preLLM.usedLLM) {
    return {
      ...ruleUnderstanding,
      source: 'rule',
      llmFallbackReason: preLLM.fallbackReason,
    };
  }

  const rewrites = (preLLM.rewrittenQueries ?? [])
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && s.length <= 140)
    .slice(0, 2);

  if (rewrites.length > 0) {
    const joinedRewrites = rewrites.join(' ');
    const orig = ruleUnderstanding.originalQuery;

    // 1. Negation / restriction preservation ("영수증만", "없이", "안 돼", "불가" 등)
    if (NEGATION_CONSTRAINT_RE.test(orig)) {
      const hasNegationOrRestrictionInRewrite =
        /(?:영수증\s*만|만\s*(?:있|내|제출|으로)|없이|안\s*(?:되|돼|됨)|불가|제외|단독|부족|충분|미보유|미지참|못\s*)/.test(
          joinedRewrites
        );
      if (!hasNegationOrRestrictionInRewrite) {
        return {
          ...ruleUnderstanding,
          source: 'rule',
          llmFallbackReason: 'LLM 질의 재작성이 원문의 부정·제한 조건을 누락하여 규칙 기반 분석으로 폴백',
        };
      }
    }

    // 2. Numeric & grade symbol preservation
    const origTokens = Array.from(orig.matchAll(NUMBER_OR_GRADE_RE))
      .map((m) => m[0].trim().toUpperCase())
      .filter((t) => /\d|[A-F]\+?/.test(t));
    for (const tok of origTokens) {
      const numOnly = tok.replace(/[^\d.+A-F]/g, '');
      if (numOnly.length >= 2 && !joinedRewrites.toUpperCase().includes(numOnly)) {
        return {
          ...ruleUnderstanding,
          source: 'rule',
          llmFallbackReason: `LLM 질의 재작성이 원문의 수치·성적 기호(${tok})를 누락하여 규칙 기반 분석으로 폴백`,
        };
      }
    }

    // 3. Explicit user constraint preservation (campus / deferral / leave status)
    const criticalConstraints: Array<[RegExp, RegExp, string]> = [
      [/졸업\s*유예|학사학위취득유예/, /유예/, '졸업유예'],
      [/휴학생|휴학\s*중/, /휴학/, '휴학생'],
      [/죽전/, /죽전/, '죽전캠퍼스'],
      [/천안/, /천안/, '천안캠퍼스'],
    ];
    for (const [origRe, rewriteRe, label] of criticalConstraints) {
      if (origRe.test(orig) && !rewriteRe.test(joinedRewrites)) {
        return {
          ...ruleUnderstanding,
          source: 'rule',
          llmFallbackReason: `LLM 질의 재작성이 사용자 조건(${label})을 누락하여 규칙 기반 분석으로 폴백`,
        };
      }
    }

    // 4. Topic-switch / new-question isolation: reject prior-topic leakage
    if (
      (ruleUnderstanding.contextRelation === 'topic_switch' ||
        ruleUnderstanding.contextRelation === 'new_question') &&
      previousTopicLabel
    ) {
      const prevKey = previousTopicLabel.split(/[\s(]/)[0];
      if (prevKey.length >= 2 && !orig.includes(prevKey) && joinedRewrites.includes(prevKey)) {
        return {
          ...ruleUnderstanding,
          source: 'rule',
          llmFallbackReason: `LLM 질의 재작성이 주제 전환 시 이전 맥락(${prevKey})을 혼입하여 규칙 기반 분석으로 폴백`,
        };
      }
    }
  }

  // Merge validated intent, topics, entities, missingSlots, and rewrittenQueries
  const mergedIntent =
    preLLM.intent && VALID_INTENTS.has(preLLM.intent) && ruleUnderstanding.intent === 'unknown'
      ? preLLM.intent
      : ruleUnderstanding.intent;

  const validLLMTopics = (preLLM.topics ?? []).filter((t): t is ConversationTopic =>
    VALID_TOPICS.has(t)
  );
  const mergedTopics =
    ruleUnderstanding.topics.length > 0
      ? Array.from(new Set([...ruleUnderstanding.topics, ...validLLMTopics]))
      : validLLMTopics;

  const mergedEntities: ExtractedEntities = {
    ...ruleUnderstanding.entities,
  };

  const mergedMissing = Array.from(
    new Set([...ruleUnderstanding.missingInformation, ...(preLLM.missingSlots ?? []).slice(0, 3)])
  );

  return {
    ...ruleUnderstanding,
    intent: mergedIntent,
    topics: mergedTopics,
    entities: mergedEntities,
    needsClarification: ruleUnderstanding.needsClarification || Boolean(preLLM.needsClarification && preLLM.clarificationQuestion),
    clarificationQuestion: ruleUnderstanding.clarificationQuestion ?? (preLLM.needsClarification ? preLLM.clarificationQuestion?.slice(0,160) ?? null : null),
    missingInformation: mergedMissing,
    source: 'local-llm',
    llmRewrittenQueries: rewrites.length > 0 ? rewrites : undefined,
  };
}

/**
 * P0-1: Pre-retrieval Local LLM Query Understanding (runs BEFORE retrieve(), at most once per turn).
 * Strictly schema-validated; any error or parse failure falls back cleanly to rule-based understanding.
 */
export async function runPreRetrievalLLMQueryUnderstanding(params: {
  query: string;
  recentHistory: Array<string | import('../../types/conversation').ConversationHistoryMessage>;
  generate: LLMGenerateFn;
}): Promise<PreRetrievalLLMUnderstanding> {
  const { query, recentHistory, generate } = params;
  const userPrompt = [
    recentHistory.length > 0 ? `[이전 대화 — 사용자 진술과 이전 안내를 구분하세요]\n${recentHistory.slice(-6).map(m => typeof m === 'string' ? `사용자: ${m}` : `${m.role === 'user' ? '사용자' : '이전 안내'}: ${m.answer?.localLLMMeta?.naturalExplanation ?? m.text}`.slice(0,500)).join('\n')}` : '',
    `[현재 사용자 질문]\n${query.trim()}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const res = await generate({
      systemPrompt: QUERY_UNDERSTANDING_SYSTEM_PROMPT,
      userPrompt,
      maxTokens: 160,
      temperature: 0.05,
      topP: 0.9,
    });
    const jsonMatch = res.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return {
        usedLLM: false,
        fallbackReason: 'LLM 질문 이해 JSON 추출 실패 — 규칙 기반 분석 폴백',
      };
    }
    const parsed = LLMQueryUnderstandingSchema.safeParse(JSON.parse(jsonMatch[0]));
    if (!parsed.success) {
      return {
        usedLLM: false,
        fallbackReason: 'LLM 질문 이해 스키마 검증 실패 — 규칙 기반 분석 폴백',
      };
    }

    const d = parsed.data;
    const safeIntent = VALID_INTENTS.has(d.intent as ConversationIntent)
      ? (d.intent as ConversationIntent)
      : undefined;
    const safeTopics = d.topics.filter((t): t is ConversationTopic =>
      VALID_TOPICS.has(t as ConversationTopic)
    );
    const safeRewrites = d.rewrittenQueries
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && s.length <= 140)
      .slice(0, 2);

    return {
      usedLLM: true,
      intent: safeIntent,
      topics: safeTopics,
      rewrittenQueries: safeRewrites,
      entities: d.entities as Partial<ExtractedEntities>,
      missingSlots: d.missingSlots.slice(0, 3),
      needsClarification: d.needsClarification,
      clarificationQuestion: d.clarificationQuestion,
    };
  } catch (err) {
    return {
      usedLLM: false,
      fallbackReason: `LLM 질문 이해 실행 오류(${err instanceof Error ? err.message : 'unknown'}) — 규칙 기반 분석 폴백`,
    };
  }
}

/**
 * Legacy helper retained for backward compatibility; delegates to runPreRetrievalLLMQueryUnderstanding + validation.
 */
export async function enhanceQueryUnderstandingWithLLM(params: {
  ruleUnderstanding: QueryUnderstandingResult;
  recentHistory: string[];
  generate: LLMGenerateFn;
  previousTopicLabel?: string | null;
}): Promise<LLMQueryUnderstandingEnhancement> {
  const preLLM = await runPreRetrievalLLMQueryUnderstanding({
    query: params.ruleUnderstanding.originalQuery,
    recentHistory: params.recentHistory,
    generate: params.generate,
  });
  const merged = validateAndMergePreRetrievalUnderstanding({
    ruleUnderstanding: params.ruleUnderstanding,
    preLLM,
    previousTopicLabel: params.previousTopicLabel,
  });
  return {
    understanding: merged,
    rewrittenQueries: merged.llmRewrittenQueries ?? [merged.normalizedQuery],
    usedLLM: merged.source === 'local-llm',
    fallbackReason: merged.llmFallbackReason,
  };
}
