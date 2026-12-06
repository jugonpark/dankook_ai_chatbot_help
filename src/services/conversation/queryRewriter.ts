import type {
  ConversationIntent,
  ConversationTopic,
  DialogueState,
  ExtractedEntities,
} from '../../types/conversation';
import { isReplyToPendingClarification } from './queryUnderstanding';
import { TOPIC_LABELS } from './topicTracker';

const DEGREE_LABELS = {
  bachelor: '학부',
  master: '석사학위과정',
  doctor: '박사학위과정',
  combined: '석박사 통합과정',
} as const;

export interface RewriteResult {
  originalQuery: string;
  rewrittenQuery: string;
  wasRewritten: boolean;
}

/**
 * Rewrites elliptical / contextual follow-up queries into self-contained search queries
 * using DialogueState, while NEVER contaminating an explicit brand-new topic.
 */
export function rewriteContextualQuery(params: {
  query: string;
  state: DialogueState;
  intent: ConversationIntent;
  activeTopic: ConversationTopic | null;
  topicSwitched: boolean;
  mentionedTopics: ConversationTopic[];
  entities: ExtractedEntities;
}): RewriteResult {
  const { query, state, intent, activeTopic, topicSwitched, mentionedTopics, entities } = params;
  const original = query.trim();

  // Case 1: Answering a pending slot clarification ("학부야", "대학원이야", "석사")
  // Only apply if the user actually answered the clarification — NOT if they asked a brand-new question!
  if (
    state.pendingClarification &&
    isReplyToPendingClarification(original, state, mentionedTopics, entities)
  ) {
    const base = state.pendingClarification.originalQuery;
    const qualifierParts: string[] = [];
    if (entities.studentType === 'graduate') qualifierParts.push('대학원');
    else if (entities.studentType === 'undergraduate') qualifierParts.push('학부');
    if (entities.degreeType && entities.degreeType !== 'bachelor') {
      qualifierParts.push(DEGREE_LABELS[entities.degreeType]);
    }
    const qualifier = qualifierParts.length > 0 ? qualifierParts.join(' ') : original;
    return {
      originalQuery: original,
      rewrittenQuery: `${qualifier} ${base}`.trim(),
      wasRewritten: true,
    };
  }

  // Case 2: Explicit new topic or first turn -> do NOT inject previous topic
  if (state.turnCount === 0 || topicSwitched || !activeTopic || activeTopic === 'general') {
    return { originalQuery: original, rewrittenQuery: original, wasRewritten: false };
  }

  // Case 2.5: Campus-life benefit follow-up (e.g., "휴학생도 사용할 수 있나?" after MS 365 / Excel)
  if (activeTopic === 'student_benefit' && !mentionedTopics.includes('student_benefit')) {
    const lastLifeHint = state.lastLifeItemIds?.includes('DKU-LIFE-BENEFIT-MS365')
      ? 'Microsoft 365 오피스 엑셀'
      : state.lastLifeItemIds?.includes('DKU-LIFE-BENEFIT-MATLAB')
        ? 'MATLAB 매트랩'
        : '학생 혜택 무료 소프트웨어';
    return {
      originalQuery: original,
      rewrittenQuery: `${lastLifeHint} ${original}`.trim(),
      wasRewritten: true,
    };
  }

  // Case 3: Current query already explicitly mentions the topic AND isn't a short correction
  const alreadyMentionsTopic = mentionedTopics.includes(activeTopic);
  const isShortElliptical =
    !alreadyMentionsTopic ||
    intent === 'follow_up' ||
    intent === 'correction' ||
    original.length <= 16;

  if (!isShortElliptical) {
    return { originalQuery: original, rewrittenQuery: original, wasRewritten: false };
  }

  const topicLabel = TOPIC_LABELS[activeTopic];
  const audiencePrefix =
    entities.studentType === 'graduate' || state.studentType === 'graduate'
      ? '대학원'
      : '학부생';
  const degreePrefix =
    entities.degreeType && entities.degreeType !== 'bachelor'
      ? DEGREE_LABELS[entities.degreeType]
      : '';

  // Clean discourse filler prefixes ("그럼", "그러면", "아니", "말고")
  const stripped = original
    .replace(/^(?:그럼|그러면|근데|그런데|혹시|아니|아뇨|말고)\s+/g, '')
    .trim();

  // Targeted natural rewrites by intent + activeTopic
  if (intent === 'correction' || (intent === 'follow_up' && (entities.degreeType || entities.studentType))) {
    const targetScope = degreePrefix || audiencePrefix;
    const topicPhrase =
      activeTopic === 'graduation' && (entities.studentType === 'graduate' || state.studentType === 'graduate')
        ? '대학원 취득학점 이수학점 연구지도학점'
        : `${topicLabel} 조건 및 기준`;
    return {
      originalQuery: original,
      rewrittenQuery: `${targetScope} ${topicPhrase}`.trim(),
      wasRewritten: true,
    };
  }

  if (entities.isGraduationDeferred && !/\d+\s*학점|[A-F]\+/i.test(original) && (activeTopic === 'credit_waiver' || activeTopic === 'retake')) {
    return {
      originalQuery: original,
      rewrittenQuery: `학사학위취득유예자 ${topicLabel} 가능 여부 예외`,
      wasRewritten: true,
    };
  }

  if (entities.collegeOrDept) {
    return {
      originalQuery: original,
      rewrittenQuery: `${entities.collegeOrDept} ${topicLabel} ${stripped} 가능 여부 예외 기준`,
      wasRewritten: true,
    };
  }

  if (intent === 'quantity') {
    return {
      originalQuery: original,
      rewrittenQuery: `${audiencePrefix} ${degreePrefix} ${topicLabel} ${stripped} 최대 한도`.replace(/\s+/g, ' ').trim(),
      wasRewritten: true,
    };
  }

  if (intent === 'deadline') {
    return {
      originalQuery: original,
      rewrittenQuery: `${audiencePrefix} ${topicLabel} 신청 기간 기한 ${stripped}`.replace(/\s+/g, ' ').trim(),
      wasRewritten: true,
    };
  }

  if (intent === 'application_method') {
    return {
      originalQuery: original,
      rewrittenQuery: `${audiencePrefix} ${topicLabel} 신청 방법 절차 ${stripped}`.replace(/\s+/g, ' ').trim(),
      wasRewritten: true,
    };
  }

  if (intent === 'exception' || intent === 'eligibility') {
    return {
      originalQuery: original,
      rewrittenQuery: `${audiencePrefix} ${degreePrefix} ${topicLabel} ${stripped} 예외 가능 여부`.replace(/\s+/g, ' ').trim(),
      wasRewritten: true,
    };
  }

  // Generic contextual expansion
  return {
    originalQuery: original,
    rewrittenQuery: `${audiencePrefix} ${degreePrefix} ${topicLabel} ${stripped}`.replace(/\s+/g, ' ').trim(),
    wasRewritten: true,
  };
}
