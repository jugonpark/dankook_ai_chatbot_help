import { z } from 'zod';
import type {
  ContextRelation,
  ConversationIntent,
  ConversationTopic,
  DialogueState,
  ExtractedEntities,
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
  if (/언제까지|기한|며칠\s*이내|마감|신청\s*기간/.test(q) || intent === 'deadline') return 'deadline';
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

  if (/어디서|어디로|어디에|신청\s*경로|제출처|포털/.test(q)) facts.push('신청 경로/제출처');
  if (/언제까지|며칠|기한|마감|기간/.test(q)) facts.push('신청 기한');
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
  if (entities.isGraduationDeferred || /졸업\s*유예|학사학위취득유예/.test(q)) {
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
  if (state.turnCount > 0 || contextRelation !== 'new_question') {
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
    mentionedTopics.length > 0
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

/**
 * P1 Advanced AI Mode: Optional Local LLM Query Understanding using QUERY_UNDERSTANDING_SYSTEM_PROMPT.
 * Strictly schema-validated; any error or timeout falls back cleanly to rule-based understanding.
 */
export async function enhanceQueryUnderstandingWithLLM(params: {
  ruleUnderstanding: QueryUnderstandingResult;
  recentHistory: string[];
  generate: LLMGenerateFn;
}): Promise<LLMQueryUnderstandingEnhancement> {
  const { ruleUnderstanding, recentHistory, generate } = params;
  const userPrompt = [
    recentHistory.length > 0 ? `[이전 대화 최근 질문]\n${recentHistory.slice(-2).join('\n')}` : '',
    `[현재 사용자 질문]\n${ruleUnderstanding.originalQuery}`,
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
        understanding: ruleUnderstanding,
        rewrittenQueries: [ruleUnderstanding.normalizedQuery],
        usedLLM: false,
        fallbackReason: 'LLM 질문 이해 JSON 추출 실패 — 규칙 기반 분석 폴백',
      };
    }
    const parsed = LLMQueryUnderstandingSchema.safeParse(JSON.parse(jsonMatch[0]));
    if (!parsed.success) {
      return {
        understanding: ruleUnderstanding,
        rewrittenQueries: [ruleUnderstanding.normalizedQuery],
        usedLLM: false,
        fallbackReason: 'LLM 질문 이해 스키마 검증 실패 — 규칙 기반 분석 폴백',
      };
    }

    const llmData = parsed.data;
    const mergedRewrites = llmData.rewrittenQueries
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && s.length <= 120)
      .slice(0, 2);

    return {
      understanding: {
        ...ruleUnderstanding,
        missingInformation:
          ruleUnderstanding.missingInformation.length > 0
            ? ruleUnderstanding.missingInformation
            : llmData.missingSlots.slice(0, 3),
        source: 'local-llm',
      },
      rewrittenQueries: mergedRewrites.length > 0 ? mergedRewrites : [ruleUnderstanding.normalizedQuery],
      usedLLM: true,
    };
  } catch (err) {
    return {
      understanding: ruleUnderstanding,
      rewrittenQueries: [ruleUnderstanding.normalizedQuery],
      usedLLM: false,
      fallbackReason: `LLM 질문 이해 실행 오류(${err instanceof Error ? err.message : 'unknown'}) — 규칙 기반 분석 폴백`,
    };
  }
}
