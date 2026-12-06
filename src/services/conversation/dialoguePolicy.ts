import type {
  CalculationResultData,
  ConversationIntent,
  DialoguePolicyAction,
  DialogueState,
  PendingClarification,
} from '../../types/conversation';

export function decideDialoguePolicy(params: {
  intent: ConversationIntent;
  state: DialogueState;
  clarification: PendingClarification | null;
  calculationResult: CalculationResultData | null;
  hasComparisonMatch: boolean;
  wasRewritten: boolean;
  hasExplicitArticleReference?: boolean;
}): DialoguePolicyAction {
  const { intent, state, clarification, calculationResult, hasComparisonMatch, wasRewritten } =
    params;

  if (intent === 'greeting') return 'GREET';
  if (intent === 'gratitude') return 'THANK';
  if (intent === 'out_of_scope') return 'OUT_OF_SCOPE';
  if (intent === 'calculation' && calculationResult) return 'RUN_TOOL';
  if (intent === 'comparison' && hasComparisonMatch) return 'COMPARE_SYSTEMS';
  if (intent === 'source_request' && !params.hasExplicitArticleReference && state.turnCount > 0) {
    return 'SHOW_SOURCE';
  }
  if (clarification) return 'CLARIFY_SLOT';
  if (wasRewritten && state.turnCount > 0) return 'FOLLOW_UP_CONTEXT';
  return 'SEARCH_RETRIEVAL';
}
