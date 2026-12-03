import type { CampusOption, UserRole } from '../../types/life';
import type { DialogueState } from '../../types/conversation';
import type { AudienceScope } from '../../types/regulation';

export function createInitialDialogueState(
  conversationId: string,
  options: {
    studentType?: AudienceScope;
    userRole?: UserRole;
    campus?: CampusOption;
    grade?: number | null;
    admissionYear?: number | null;
  } = {}
): DialogueState {
  return {
    conversationId,
    activeTopic: null,
    previousTopic: null,
    activeIntent: 'unknown',
    studentType: options.studentType ?? 'undergraduate',
    userRole: options.userRole ?? 'enrolled',
    campus: options.campus ?? 'both',
    grade: options.grade ?? null,
    admissionYear: options.admissionYear ?? null,
    extractedEntities: {},
    activeSlots: {},
    missingSlots: [],
    previousQuery: null,
    rewrittenQuery: null,
    lastRetrievedArticles: [],
    lastAnswerSummary: null,
    dialogueHistory: [],
    turnCount: 0,
    pendingClarification: null,
  };
}

/**
 * Isolated per-session memory manager (strictly separates different conversations).
 */
export class ConversationMemoryStore {
  private states = new Map<string, DialogueState>();

  public getOrCreate(
    conversationId: string,
    defaults: {
      studentType?: AudienceScope;
      userRole?: UserRole;
      campus?: CampusOption;
      grade?: number | null;
      admissionYear?: number | null;
    } = {}
  ): DialogueState {
    let state = this.states.get(conversationId);
    if (!state) {
      state = createInitialDialogueState(conversationId, defaults);
      this.states.set(conversationId, state);
    } else {
      // Sync user-selected profile preferences without clobbering active dialogue topic
      if (defaults.userRole) state.userRole = defaults.userRole;
      if (defaults.campus) state.campus = defaults.campus;
      if (defaults.grade !== undefined) state.grade = defaults.grade;
      if (defaults.admissionYear !== undefined) state.admissionYear = defaults.admissionYear;
    }
    return state;
  }

  public save(state: DialogueState): void {
    this.states.set(state.conversationId, state);
  }

  public reset(conversationId: string): void {
    this.states.delete(conversationId);
  }

  public clearAll(): void {
    this.states.clear();
  }
}
