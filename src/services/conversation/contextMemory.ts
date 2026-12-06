import type { AnswerSource, ConversationHistoryMessage, DialogueState, ExtractedEntities } from '../../types/conversation';
import type { StructuredAnswer } from '../../types/regulation';
import { VERIFIED_DEPARTMENT_NOTICES } from '../personal/noticeEngine';
import { extractEntities, isNegatedCollege } from './entityExtractor';

export function updatePersistentEntities(previous: ExtractedEntities, query: string, explicit: ExtractedEntities): ExtractedEntities {
  const next = { ...previous };
  if (isHypotheticalProfile(query)) return next;
  if (next.collegeOrDept && isNegatedCollege(query, next.collegeOrDept)) delete next.collegeOrDept;
  for (const key of ['studentType', 'degreeType', 'collegeOrDept', 'campus', 'grade', 'admissionYear', 'isGraduationDeferred', 'isSpecialGradSchool'] as const) {
    if (key === 'isGraduationDeferred' && !/나는|저는|내가|중이야|중입니다|중이에요|중인데|상태인데|유예자인데|아니야|아니에요|취소|끝났/.test(query)) continue;
    if (key === 'collegeOrDept' && !/나는|저는|내가|소속|생이야|생입니다|생인데|학과야|학과입니다|학과인데|의대인데|치대인데|약대인데|전공인데/.test(query)) continue;
    if (explicit[key] !== undefined) Object.assign(next, { [key]: explicit[key] });
  }
  if (explicit.isGraduationDeferred === false) next.isGraduationDeferred = false;
  if (explicit.studentType === 'undergraduate') {
    next.degreeType = 'bachelor';
    delete next.isSpecialGradSchool;
  }
  return next;
}

export function isHypotheticalProfile(query: string): boolean {
  return /만약|라면|가정|라고\s*치고|친구|동생|선배|후배|다른\s*학생/.test(query);
}

export function getAnswerSources(answer: StructuredAnswer): AnswerSource[] {
  if (answer.answerSources) return answer.answerSources;
  if (!answer.isGrounded) return [];
  const sources: AnswerSource[] = [answer.primaryArticle, ...answer.secondaryArticles]
    .filter(a => a !== null)
    .map(a => ({kind:'regulation',id:a!.id,label:`${a!.regulation_name} ${a!.article_number}(${a!.article_title})`,url:a!.source_url || 'https://rule.dankook.ac.kr/'}));
  for (const h of answer.lifeItems ?? []) sources.push({kind:'life',id:h.item.id,label:`${h.item.title} (${h.item.department})`,url:h.item.source_url});
  for (const u of answer.conversationMeta?.evidenceUnits ?? []) {
    const n = VERIFIED_DEPARTMENT_NOTICES.find(n => n.id === u.noticeId);
    if (n) sources.push({kind:'notice',id:n.id,label:`${n.department} ${n.title}`,url:n.sourceUrl});
  }
  return [...new Map(sources.map(s => [s.id, s])).values()];
}

/** Rehydrate only from this chat's saved turns; never run retrieval or mutations during recovery. */
export function getCompletedConversationHistory(history: ConversationHistoryMessage[]): ConversationHistoryMessage[] {
  const completed: ConversationHistoryMessage[] = [];
  let user: ConversationHistoryMessage | undefined;
  for (const message of history) {
    if (message.role === 'user') user = message;
    else {
      if (message.answer) {
        if (user) completed.push(user);
        completed.push(message);
      }
      user = undefined;
    }
  }
  return completed;
}

export function restoreDialogueState(state: DialogueState, history: ConversationHistoryMessage[]): void {
  if (state.turnCount > 0) {
    const latest = history.filter(m => m.role === 'assistant' && m.answer).at(-1)?.answer;
    if (latest && !latest.conversationMeta) {
      state.lastAnswerSources = getAnswerSources(latest);
      state.lastRetrievedArticles = [latest.primaryArticle, ...latest.secondaryArticles].filter(a => a !== null);
      state.lastLifeItemIds = (latest.lifeItems ?? []).map(h => h.item.id);
      state.lastAnswerSummary = latest.coreAnswer;
    }
    return;
  }
  let pendingUser: string | undefined;
  for (const msg of history) {
    if (msg.role === 'user') {
      pendingUser = msg.text;
    } else if (msg.answer) {
      // Only the latest user message paired with a successful answer belongs to a completed turn.
      if (pendingUser) {
        state.persistentEntities = updatePersistentEntities(state.persistentEntities ?? {}, pendingUser, extractEntities(pendingUser));
        state.previousQuery = pendingUser;
      }
      pendingUser = undefined;
      const answer = msg.answer;
      const meta = answer.conversationMeta;
      if (meta) {
        state.turnCount = meta.turnCount;
        state.lastTurnId = meta.turnId;
        state.activeTopic = meta.topic;
        state.previousTopic = meta.previousTopic;
        state.activeIntent = meta.intent;
        state.persistentEntities = meta.persistentEntities ?? state.persistentEntities;
        state.pendingClarification = meta.pendingClarification ?? null;
        state.lastInputScope = meta.lastInputScope ?? state.lastInputScope;
      }
      state.studentType = meta?.persistentScope ?? answer.scope;
      state.lastAnswerSummary = answer.localLLMMeta?.naturalExplanation ?? msg.text;
      if (!meta || !['GREET','THANK','SHOW_SOURCE'].includes(meta.policyAction)) {
        state.lastRetrievedArticles = [answer.primaryArticle, ...answer.secondaryArticles].filter(a => a !== null);
        state.lastLifeItemIds = (answer.lifeItems ?? []).map(h => h.item.id);
        state.lastAnswerSources = getAnswerSources(answer);
      } else if (answer.answerSources) {
        state.lastAnswerSources = answer.answerSources;
      }
    } else {
      pendingUser = undefined;
    }
  }
}
