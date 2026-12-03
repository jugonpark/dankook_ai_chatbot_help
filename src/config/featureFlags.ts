/**
 * Release Feature Flags for DKU Rule Finder.
 * Allows disabling advanced experimental subsystems without touching core search/chat.
 */
export const FEATURE_FLAGS = {
  ENABLE_AGENT: true,
  ENABLE_LOCAL_LLM: true,
  ENABLE_BROWSER_EVAL_LAB: true,
} as const;
