import type {
  ConversationTopic,
  DialogueState,
  ExtractedEntities,
  PendingClarification,
} from '../../types/conversation';
import type { AudienceScope } from '../../types/regulation';

// Topics where undergraduate and graduate rules have completely different numbers/criteria
const SCOPE_SENSITIVE_TOPICS = new Set<ConversationTopic>([
  'graduation',
  'leave_of_absence',
  'course_credits',
  'probation_expulsion',
]);

/**
 * Checks whether an essential disambiguating slot is missing.
 * Never asks unnecessary questions if the user already specified 학부/대학원 or has a narrow scope.
 */
export function checkMissingSlots(params: {
  query: string;
  scope: AudienceScope;
  state: DialogueState;
  activeTopic: ConversationTopic | null;
  entities: ExtractedEntities;
}): PendingClarification | null {
  const { query, scope, state, activeTopic, entities } = params;

  // Already answering a clarification -> do not ask again
  if (state.pendingClarification) return null;

  // Only ask studentType clarification when:
  // 1. Effective search scope is 'all' (unfiltered)
  // 2. User did NOT mention 학부/대학원/석사/박사/C+/졸업유예/학점포기
  // 3. Topic differs significantly between undergraduate and graduate
  if (
    scope === 'all' &&
    !entities.studentType &&
    !entities.degreeType &&
    !/막학기|C\+|학점포기|졸업유예|재수강/.test(query) &&
    activeTopic &&
    SCOPE_SENSITIVE_TOPICS.has(activeTopic)
  ) {
    const topicHint: Record<string, string> = {
      graduation: '학부 졸업 기준인가요, 대학원 학위취득 기준인가요?',
      leave_of_absence: '학부생 휴학 기준인가요, 대학원생 휴학 기준인가요?',
      course_credits: '학부 학기당 수강학점 기준인가요, 대학원 학기당 취득학점 기준인가요?',
      probation_expulsion: '학부생 제적·학사경고 기준인가요, 대학원생 제적 기준인가요?',
    };
    return {
      slotName: 'studentType',
      originalQuery: query.trim(),
      question:
        topicHint[activeTopic] ??
        '학부 규정 기준과 대학원 규정 기준이 다릅니다. 어느 과정을 기준으로 안내해 드릴까요?',
      options: [
        { label: '학부생 기준', value: '학부 기준' },
        { label: '대학원생 기준', value: '대학원 기준' },
      ],
    };
  }

  return null;
}
