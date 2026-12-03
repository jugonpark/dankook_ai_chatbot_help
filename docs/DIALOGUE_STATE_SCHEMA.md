# DIALOGUE STATE SCHEMA — 대화 상태 및 메모리 스키마

대화 메시지의 영속 보관(`useChatSessions` → `localStorage`)과 검색·맥락 추론에 사용되는 구조화된 상태(`DialogueState` → Web Worker `ConversationMemoryStore`)를 분리하여 관리합니다.

## 1. `DialogueState` (`src/types/conversation.ts`)

```ts
export interface DialogueState {
  conversationId: string;                  // 세션 고유 ID (세션 간 완전 격리)
  activeTopic: ConversationTopic | null;   // 현재 활성 주제 (예: 'retake', 'leave_of_absence')
  previousTopic: ConversationTopic | null; // 직전 주제 (주제 전환 추적용)
  activeIntent: ConversationIntent;        // 최근 턴 의도
  studentType: AudienceScope;              // 'undergraduate' | 'graduate' | 'all'
  userRole: UserRole;                      // 신입생/재학생/복학생/졸업예정자/대학원생/졸업생
  campus: CampusOption;                    // 'both' | 'jukjeon' | 'cheonan'
  grade: number | null;                    // 학년 (선택)
  admissionYear: number | null;            // 입학연도 (선택)
  extractedEntities: ExtractedEntities;    // 최신 턴까지 추출된 엔티티 (주제 전환 시 초기화)
  activeSlots: Record<string, string | number | boolean>;
  missingSlots: string[];                  // 미충족 필수 슬롯
  previousQuery: string | null;            // 직전 사용자 원문 질문
  rewrittenQuery: string | null;           // 직전 내부 검색용 재구성 질의
  lastRetrievedArticles: Article[];        // 직전 검색된 공식 근거 조항 목록
  lastAnswerSummary: string | null;        // 직전 핵심 답변 요약
  dialogueHistory: DialogueTurnSummary[];  // 최근 12턴 구조화 이력
  turnCount: number;                       // 현재 세션 턴 수
  pendingClarification: PendingClarification | null; // 슬롯 확인 대기 상태
}
```

## 2. 상태 전이 핵심 규칙
1. **세션 격리**: 서로 다른 `conversationId`는 별도 `DialogueState` 엔트리를 가지므로 대화 A의 맥락이 대화 B로 혼입되지 않습니다.
2. **주제 전환 초기화**: 사용자가 새로운 주제를 명시적으로 질문하면 `topicSwitched = true`가 되며, 이전 주제의 `extractedEntities`를 이어받지 않고 `queryRewriter`가 원본 질문을 그대로 검색합니다.
3. **최신 조건 우선**: `"학부 휴학 기간 알려줘"` → `"아니 대학원이야"`처럼 조건을 정정하면 최신 `entities.studentType`이 이전 `studentType`을 즉시 덮어씁니다.
4. **프라이버시 보장**: 모든 대화 상태와 기록은 브라우저 로컬 메모리/`localStorage`에만 저장되며 외부 서버로 일절 전송되지 않습니다.
