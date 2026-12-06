import type { ConversationTopic, DialogueState, ExtractedEntities } from '../../types/conversation';
import type { Article } from '../../types/regulation';

export const TOPIC_LABELS: Record<ConversationTopic, string> = {
  retake: '동일과목 재수강',
  semester_retake: '학기재수강',
  credit_waiver: '학점포기',
  leave_of_absence: '휴학',
  return_to_school: '복학',
  attendance: '출석 및 결석 과락',
  excused_absence: '유고결석(공결) 출석인정',
  probation_expulsion: '학사경고 및 제적',
  graduation: '졸업요건 및 수료',
  graduation_deferral: '학사학위취득유예(졸업유예)',
  early_graduation: '조기졸업',
  course_credits: '학기당 수강·취득학점',
  transfer: '전부(과) / 전과',
  multi_major: '다전공(복수·부전공)',
  scholarship: '장학금',
  student_benefit: '학생 혜택(소프트웨어·IT4U)',
  career: '취업 및 진로지원',
  extracurricular: '비교과 및 DKU 마일리지',
  certificate: '인터넷 증명발급',
  general: '일반 학칙',
};

const TOPIC_PATTERNS: Array<{ topic: ConversationTopic; pattern: RegExp }> = [
  { topic: 'semester_retake', pattern: /학기\s*재수강|한\s*학기.*통째로.*삭제/ },
  { topic: 'retake', pattern: /재수강|씨플|과목\s*다시\s*듣|재이수/ },
  { topic: 'credit_waiver', pattern: /학점\s*포기|성적[을를]?\s*(?:지우|삭제)|과목[을를]?\s*(?:지우|삭제)|학점[을를]?\s*삭제/ },
  { topic: 'graduation_deferral', pattern: /졸업\s*유예|학사학위취득\s*유예|졸업[을를]?\s*(?:미루|연기)/ },
  { topic: 'early_graduation', pattern: /조기\s*졸업|조졸|빨리\s*졸업/ },
  { topic: 'graduation', pattern: /졸업\s*요건|졸업\s*학점|졸업하려면|졸업\s*기준|졸업\s*자가진단|수료\s*학점|석사.*(?:몇\s*학점|이수|취득)|박사.*(?:몇\s*학점|이수|취득)|통합과정.*(?:몇\s*학점|이수|취득)/ },
  {
    topic: 'excused_absence',
    pattern:
      /유고\s*결석|공결|출석\s*인정|병결|(?:아파서|아프|병원|진료|진단서|소견서|영수증).*(?:빠졌|빠지|결석|못\s*갔)|(?:빠졌|빠지|결석).*(?:아파|병원|진료|진단서|소견서|영수증)/,
  },
  { topic: 'attendance', pattern: /결석|출석|수업\s*빠지|과락|f\s*받/i },
  { topic: 'probation_expulsion', pattern: /학사\s*경고|학고|제적|잘리|짤리|퇴학/ },
  { topic: 'return_to_school', pattern: /복학/ },
  { topic: 'leave_of_absence', pattern: /휴학/ },
  { topic: 'course_credits', pattern: /학기당\s*(?:수강|취득)|한\s*학기.*(?:최대|최저|최소).*학점|수강\s*학점|추가\s*수강|학점\s*이월/ },
  { topic: 'transfer', pattern: /전부\s*\(과\)|전과|학과[을를]?\s*옮|과[을를]?\s*바꾸/ },
  { topic: 'multi_major', pattern: /다전공|복수\s*전공|부전공|복전|부전|연계\s*전공/ },
  { topic: 'scholarship', pattern: /장학금|국가장학|근로장학|성적장학|범정|혜당/ },
  {
    topic: 'student_benefit',
    pattern:
      /ms\s*365|microsoft\s*365|무료\s*오피스|오피스|office|엑셀|excel|워드|파워포인트|피피티|ppt|matlab|매트랩|spss|it4u|무료\s*소프트웨어|학교\s*혜택|학생\s*혜택|무료로\s*(?:쓸|사용|설치|이용)/i,
  },
  { topic: 'career', pattern: /취업|대학일자리|진로\s*상담|자소서|추천\s*채용|job\.dankook/i },
  { topic: 'extracurricular', pattern: /영웅스토리|비교과|마일리지/ },
  { topic: 'certificate', pattern: /증명서|증명\s*발급|icert|성적증명서|재학증명서|졸업증명서/i },
];

const ARTICLE_TO_TOPIC: Record<string, ConversationTopic> = {
  'DKU-2-1-2-ARTICLE-7': 'retake',
  'DKU-2-1-2-ARTICLE-7-2': 'semester_retake',
  'DKU-2-1-2-ARTICLE-7-3': 'credit_waiver',
  'DKU-2-1-1-ARTICLE-33': 'attendance',
  'DKU-2-1-2-ARTICLE-12-2': 'excused_absence',
  'DKU-2-1-1-ARTICLE-26': 'probation_expulsion',
  'DKU-2-1-1-ARTICLE-27': 'probation_expulsion',
  'DKU-2-1-1-ARTICLE-21': 'leave_of_absence',
  'DKU-2-1-2-ARTICLE-15': 'leave_of_absence',
  'DKU-2-1-3-ARTICLE-17': 'leave_of_absence',
  'DKU-2-1-3-ARTICLE-19': 'probation_expulsion',
  'DKU-2-1-2-ARTICLE-4': 'course_credits',
  'DKU-2-1-1-ARTICLE-31': 'course_credits',
  'DKU-2-1-3-ARTICLE-29': 'course_credits',
  'DKU-2-1-4-ARTICLE-7': 'course_credits',
  'DKU-2-1-4-ARTICLE-6': 'graduation',
  'DKU-2-1-1-ARTICLE-47': 'graduation',
  'DKU-2-1-2-ARTICLE-53-2': 'graduation_deferral',
  'DKU-2-1-2-ARTICLE-40': 'early_graduation',
  'DKU-2-1-1-ARTICLE-19': 'transfer',
  'DKU-2-1-2-ARTICLE-32': 'multi_major',
};

export function detectMentionedTopics(query: string): ConversationTopic[] {
  const found: ConversationTopic[] = [];
  for (const { topic, pattern } of TOPIC_PATTERNS) {
    if (pattern.test(query) && !found.includes(topic)) {
      found.push(topic);
    }
  }
  return found;
}

export function inferTopicFromArticle(article: Article | null): ConversationTopic | null {
  if (!article) return null;
  if (ARTICLE_TO_TOPIC[article.id]) return ARTICLE_TO_TOPIC[article.id];
  const combined = `${article.chapter} ${article.article_title}`;
  const detected = detectMentionedTopics(combined);
  return detected[0] ?? 'general';
}

export interface TopicResolution {
  activeTopic: ConversationTopic | null;
  previousTopic: ConversationTopic | null;
  topicSwitched: boolean;
  mentionedTopics: ConversationTopic[];
}

/**
 * Resolves the active conversation topic while preventing unwanted context contamination
 * when the user explicitly switches to a new topic.
 */
export function resolveTopic(
  query: string,
  state: DialogueState,
  entities: ExtractedEntities
): TopicResolution {
  const mentioned = detectMentionedTopics(query);

  // Special case 1: "졸업유예 중에도 재수강할 수 있어?" (both mentioned, deferral is a condition on retake/waiver)
  if (
    mentioned.includes('graduation_deferral') &&
    (mentioned.includes('retake') || mentioned.includes('credit_waiver')) &&
    /중에도|자도|인데도|상태에서도|중에/.test(query)
  ) {
    const actionTopic: ConversationTopic = mentioned.includes('retake') ? 'retake' : 'credit_waiver';
    return {
      activeTopic: actionTopic,
      previousTopic: state.activeTopic !== actionTopic ? state.activeTopic : state.previousTopic,
      topicSwitched: state.activeTopic !== null && state.activeTopic !== actionTopic,
      mentionedTopics: [actionTopic, 'graduation_deferral'],
    };
  }

  // Special case 2: "졸업유예 중에도 돼?" while discussing retake or credit_waiver -> keep primary topic!
  if (
    mentioned.length === 1 &&
    mentioned[0] === 'graduation_deferral' &&
    /중에도|자도|인데도|상태에서도/.test(query) &&
    state.activeTopic &&
    ['retake', 'credit_waiver'].includes(state.activeTopic)
  ) {
    return {
      activeTopic: state.activeTopic,
      previousTopic: state.previousTopic,
      topicSwitched: false,
      mentionedTopics: mentioned,
    };
  }

  // Special case 3 (F01): "휴학생도?" / "휴학생도 사용할 수 있나?" / "졸업생은?" while discussing benefits/services -> keep active topic!
  if (
    mentioned.length === 1 &&
    mentioned[0] === 'leave_of_absence' &&
    /휴학생|휴학\s*중|휴학\s*상태/.test(query) &&
    (/(?:사용|이용|쓸|설치|신청|가능|돼|되나|받을|혜택)/.test(query) ||
      /^(?:그럼\s*)?(?:휴학생|휴학\s*중|휴학\s*상태)(?:도|은|는|이면)?\??$/.test(query.trim())) &&
    state.activeTopic &&
    ['student_benefit', 'scholarship', 'certificate', 'career', 'extracurricular'].includes(state.activeTopic)
  ) {
    return {
      activeTopic: state.activeTopic,
      previousTopic: state.previousTopic,
      topicSwitched: false,
      mentionedTopics: mentioned,
    };
  }

  // Multiple topics mentioned (e.g., comparison: "재수강이랑 학점포기 차이")
  if (mentioned.length >= 2) {
    return {
      activeTopic: mentioned[0],
      previousTopic: state.activeTopic,
      topicSwitched: state.activeTopic !== null && !mentioned.includes(state.activeTopic),
      mentionedTopics: mentioned,
    };
  }

  // Single explicit new topic mentioned
  if (mentioned.length === 1) {
    const next = mentioned[0];
    const switched = state.activeTopic !== null && state.activeTopic !== next;
    return {
      activeTopic: next,
      previousTopic: switched ? state.activeTopic : state.previousTopic,
      topicSwitched: switched,
      mentionedTopics: mentioned,
    };
  }

  // No explicit topic in utterance: carry over activeTopic ONLY if utterance is elliptical/contextual
  // (never force-keep an unrelated previous topic when the user asks a long self-contained new question)
  const isEllipticalOrContextual =
    /두\s*(?:제도|개|가지)|둘.*차이|차이.*알려|비교해/.test(query) ||
    (/(?:하면|해도|할\s*때|이면|한다면)/.test(query) && /등록금|수강|학점|성적|신청|탈락|불합격|환불/.test(query)) ||
    /^(?:최대|최소|몇|얼마|가능|언제|어디|신청|기한|기간|서류|예외|조건|한도|A\+|B\+|C\+|F)/i.test(query.trim()) ||
    /^(?:그럼|그러면|근데|그런데|혹시|아니|아뇨|말고|거기|그거|그건|이거|이건|어디서|언제까지|며칠|몇\s*번|몇\s*회)/.test(
      query.trim()
    ) ||
    /(?:도\s*(?:가능|돼|되나|사용|이용|포함|해당)|수업은|과목은|경우는|어디서|언제까지)/.test(
      query.trim()
    ) ||
    Boolean(entities.degreeType || entities.studentType || entities.courseGrade || entities.collegeOrDept) ||
    Boolean(state.pendingClarification);

  if (state.activeTopic && state.turnCount > 0 && isEllipticalOrContextual) {
    return {
      activeTopic: state.activeTopic,
      previousTopic: state.previousTopic,
      topicSwitched: false,
      mentionedTopics: [],
    };
  }

  return {
    activeTopic: null,
    previousTopic: state.previousTopic,
    topicSwitched: false,
    mentionedTopics: [],
  };
}
