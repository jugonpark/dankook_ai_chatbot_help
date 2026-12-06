import type {
  ConversationIntent,
  ConversationTopic,
  DialogueState,
  ExtractedEntities,
} from '../../types/conversation';

const GREETING_RE =
  /^(?:안녕(?:하세요|하십니까)?|하이|헬로|반가워(?:요)?|반갑습니다|hello|hi)[!?.~\s]*$|^(?:너(?:는|는\s*뭐야)?|당신(?:은)?|넌)\s*(?:어떤\s*챗봇|누구|무슨\s*(?:챗봇|AI|서비스)|뭐\s*하는)/i;
const GRATITUDE_RE = /^(?:고마워(?:요)?|고맙습니다|감사해(?:요)?|감사합니다|땡큐|덕분에|수고하세요|잘\s*알겠(?:어|어요|습니다)|알겠(?:어|어요|습니다)|오케이|ok)[!?.~\s]*$/i;
const SOURCE_RE =
  /(?:원문|조항\s*(?:번호|보여|알려)|근거\s*(?:조항|규정|보여)|근거(?:가)?\s*어디|어디에\s*나와|몇\s*조(?:야|인가요|에\s*있)|출처\s*(?:다시|좀|한\s*번\s*더)?\s*(?:알려|보여|뭐|어디)|공식\s*링크|링크\s*(?:다시|좀)?\s*(?:알려|보여|줘)|방금\s*(?:거|답변).*출처)/;
const COMPARISON_RE = /(?:차이|비교|다른\s*점|뭐가\s*달라|구분|(?:이랑|랑|하고|와|과)\s*.*\s*(?:차이|비교|달라))/;
const CALCULATION_RE = /(?:평점.*(?:계산|어떻게\s*돼|얼마|되려면|몇\s*점\s*받)|(?:학점).*(?:평점).*(?:받으면|되려면)|목표\s*평점)/;
const CORRECTION_RE = /^(?:아니|아\s*아니|말고|정정|바꿔서|대신|아뇨|그게\s*아니라)/;
const TOPIC_CHANGE_CUE_RE = /(?:그런데|그건\s*그렇고|다른\s*질문|딴\s*거|화제\s*바꿔)/;
const FOLLOW_UP_CUE_RE = /^(?:그럼|그러면|그것도|그건|거기서|혹시\s*그|추가로|그리고|그럼에도|근데|박사는|석사는|대학원은|학부는|의대는|졸업유예\s*중에도)/;
const EXCEPTION_RE = /(?:예외|제외|안\s*되는|불가|제한|의대|치대|약대|해병대|졸업유예\s*중에도|안\s*돼|못\s*해)/;
const ELIGIBILITY_RE = /(?:가능해|가능한가요|할\s*수\s*있|되나요|돼\??|자격|대상|누가|중에도\s*돼|도\s*돼)/;
const QUANTITY_RE = /(?:몇\s*(?:학점|번|회|학기|년|명|일|개)|최대|최소|최저|한도|얼마나\s*(?:빠지|결석|들|휴학|유예))/;
const DEADLINE_RE = /(?:언제까지|며칠\s*(?:이내|안에)|기한|기간|마감|시기|며칠)/;
const COST_RE = /(?:비용|얼마(?:야|인가요)|수수료|무료|유료|등록금\s*(?:내|부과|얼마))/;
const METHOD_RE = /(?:어떻게\s*(?:해|하나요|신청|설치|발급|써)|신청\s*(?:방법|절차)|방법|절차|어디서\s*(?:해|신청|발급))/;
const DEFINITION_RE = /(?:뭐야|뭔가요|무엇인가요|뜻|개념|정의|무슨\s*제도)/;
const CONDITION_RE = /(?:조건|기준|요건|어떤\s*경우|어떨\s*때)/;
const OUT_OF_SCOPE_RE =
  /(?:기숙사\s*(?:통금|벌점|식단)|셔틀버스|학생식당|학식|(?:학식|식당|오늘)\s*메뉴|열람실\s*좌석|주차(?:장|요금|비)|동아리방|오늘\s*날씨|날씨\s*어때|맛집|축제|라인업|편의점|카페\s*영업|영업시간|파이썬.*(?:반복문|코드)|주식.*추천|운세|로또)/;

/**
 * Classifies the user's conversational intent using syntactic/semantic signals
 * combined with current DialogueState and TopicResolution.
 */
export function classifyIntent(
  query: string,
  state: DialogueState,
  entities: ExtractedEntities,
  mentionedTopics: ConversationTopic[],
  topicSwitched: boolean
): ConversationIntent {
  const q = query.trim();

  // 1. Social intents (only when short/pure social)
  if (GREETING_RE.test(q)) return 'greeting';
  if (GRATITUDE_RE.test(q)) return 'gratitude';

  // 2. Explicit out-of-scope campus trivia
  if (OUT_OF_SCOPE_RE.test(q) && mentionedTopics.length === 0) return 'out_of_scope';

  // 3. Explicit GPA calculation tool request (requires numeric credits/GPA)
  if (
    CALCULATION_RE.test(q) &&
    ((entities.credits && entities.credits.length >= 2) ||
      (entities.gpa && entities.gpa.length >= 2))
  ) {
    return 'calculation';
  }

  // 4. Source / citation request referring to previous answer or explicit article
  if (SOURCE_RE.test(q)) return 'source_request';

  // 5. Two-system comparison (explicit topics OR contextual "두 제도의 차이" when previousTopic & activeTopic exist)
  if (
    COMPARISON_RE.test(q) &&
    (mentionedTopics.length >= 2 ||
      /졸업.*수료|수료.*졸업|휴학.*유예|재수강.*포기|석사.*박사|석사.*통합/.test(q) ||
      (/두\s*(?:제도|개|가지)|둘\s*(?:의|다)?\s*차이/.test(q) &&
        state.previousTopic !== null &&
        state.activeTopic !== null &&
        state.previousTopic !== state.activeTopic))
  ) {
    return 'comparison';
  }

  // 6. Correction of previous condition ("아니 학부 말고 대학원이야", "석사 말고 박사")
  if (CORRECTION_RE.test(q) && state.turnCount > 0) return 'correction';

  // 7. Topic change cue with a new topic
  if (topicSwitched && TOPIC_CHANGE_CUE_RE.test(q)) return 'topic_change';

  // 8. Specific informational intents
  if (EXCEPTION_RE.test(q) && (state.activeTopic !== null || mentionedTopics.length > 0)) {
    return 'exception';
  }
  if (QUANTITY_RE.test(q)) return 'quantity';
  if (DEADLINE_RE.test(q)) return 'deadline';
  if (COST_RE.test(q)) return 'cost';
  if (METHOD_RE.test(q)) return 'application_method';
  if (ELIGIBILITY_RE.test(q)) return 'eligibility';
  if (CONDITION_RE.test(q)) return 'condition';
  if (DEFINITION_RE.test(q)) return 'definition';

  // 9. Elliptical follow-up ("박사는?", "대학원은?", "그럼 그것은?")
  if (
    state.turnCount > 0 &&
    !topicSwitched &&
    (FOLLOW_UP_CUE_RE.test(q) || (q.length <= 14 && (entities.degreeType || entities.studentType || entities.collegeOrDept)))
  ) {
    return 'follow_up';
  }

  if (topicSwitched) return 'topic_change';
  if (mentionedTopics.length > 0 || entities.articleRef) return 'explanation';

  return 'unknown';
}
