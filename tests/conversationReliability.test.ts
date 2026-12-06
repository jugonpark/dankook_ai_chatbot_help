import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ConversationEngine } from '../src/services/conversation/conversationEngine';
import { createInitialDialogueState } from '../src/services/conversation/dialogueState';
import { understandQuery, validateAndMergePreRetrievalUnderstanding } from '../src/services/conversation/queryUnderstanding';
import { fuseHybridResults } from '../src/services/hybridSearch';
import { LexicalSearchEngine } from '../src/services/lexicalSearch';
import { LifeSearchEngine } from '../src/services/lifeSearch';
import { buildStructuredResponse } from '../src/services/responseBuilder';
import { rerankCandidates } from '../src/services/retrieval/reranker';
import { validateGroundedOutput } from '../src/services/localLLM/evidenceValidator';
import { enhanceAnswerWithLocalLLM } from '../src/services/localLLM/groundedGenerator';
import { MemoryStorageBackend, PersonalAcademicRepository, createEmptySnapshot } from '../src/services/personal/personalDb';
import { PersonalAgentController } from '../src/services/personal/personalAgent';
import { AgentOrchestrator } from '../src/services/agent/agentOrchestrator';
import type { Article, AudienceScope, StructuredAnswer, TableRecord } from '../src/types/regulation';
import type { LifeItem } from '../src/types/life';

const read = (name: string) => JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public/knowledge', name), 'utf8'));
const articles: Article[] = read('articles.json');
const life: LifeItem[] = read('life_items.json');
const amap = new Map(articles.map(a => [a.id, a]));
const tmap = new Map((read('tables.json') as TableRecord[]).map(t => [t.id, t]));
const lex = new LexicalSearchEngine(articles);
const lif = new LifeSearchEngine(life);
async function retrieve(query: string, scope: AudienceScope) {
  const hits = rerankCandidates(fuseHybridResults(lex.search(query, scope, 20), [], { topK: 15 }), amap, {query, scope, topK: 10});
  const answer = buildStructuredResponse({query, scope, hits, mode:'lexical-only', latencyMs:1, articleMap:amap, tableMap:tmap});
  answer.lifeItems = lif.search(query, null, {topK:5});
  return answer;
}
const engine = () => new ConversationEngine(amap, tmap, life);
const turn = (e: ConversationEngine, query: string, extra: object = {}) => e.processTurn({conversationId:'test', query, scope:'undergraduate', ...extra}, retrieve);

describe('Conversation reliability: conclusions, constraints, sources and recovery', () => {
  it('retains graduation deferral across a new retake topic', async () => {
    const e=engine(); await turn(e,'나는 졸업유예 중이야.');
    const a=await turn(e,'C+ 과목 재수강 가능해?');
    expect(a.coreAnswer).toMatch(/불가|불허|할 수 없/);
    expect(a.coreAnswer).not.toMatch(/^네/);
  });
  it('retains department exceptions across turns', async () => {
    const e=engine(); await turn(e,'나는 의대생이야.');
    expect((await turn(e,'학점포기 가능해?')).coreAnswer).toMatch(/의과|의대/);
  });
  it('keeps graduate scope on topic change and honors a later explicit selector change', async () => {
    const e=engine(); await turn(e,'대학원 휴학 기준 알려줘');
    expect((await turn(e,'복학은 어떻게 해?')).scope).toBe('graduate');
    expect((await turn(e,'복학 기준 알려줘',{scope:'all'})).scope).toBe('all');
  });
  it('cites the latest life answer, never a previous regulation', async () => {
    const e=engine(); await turn(e,'재수강 기준 알려줘'); await turn(e,'학교에서 엑셀 무료로 쓸 수 있어?');
    const a=await turn(e,'방금 답변 출처 보여줘');
    expect(a.coreAnswer).toMatch(/Microsoft 365|IT4U/);
    expect(a.primaryArticle).toBeNull();
    expect(a.coreAnswer).not.toMatch(/재수강/);
  });
  it('restores contextual turns after worker restart using saved chat', async () => {
    const first=await turn(engine(),'재수강 기준 알려줘');
    const a=await turn(engine(),'그럼 최대 몇 학점?',{history:[{role:'user',text:'재수강 기준 알려줘'},{role:'assistant',text:first.coreAnswer,answer:first}]});
    expect(a.primaryArticle?.id).toBe('DKU-2-1-2-ARTICLE-7');
    expect(a.coreAnswer).toMatch(/6학점/);
  });
  it('rejects unrelated short new questions without injecting the old topic', async () => {
    const e=engine(); await turn(e,'재수강 기준 알려줘');
    const a=await turn(e,'파이썬 반복문 알려줘');
    expect(a.isGrounded).toBe(false);
    expect(a.coreAnswer).not.toMatch(/C\+|6학점/);
    expect(a.conversationMeta?.wasRewritten).toBe(false);
  });
  it('preserves the original request when the user supplies a missing topic', async () => {
    const e=engine(); await turn(e,'어디서 언제까지 신청해?');
    const a=await turn(e,'휴학');
    expect(a.conversationMeta?.understanding?.requestedFacts).toEqual(expect.arrayContaining(['신청 경로/제출처','신청 기한']));
    expect(a.coreAnswer).toMatch(/신청|기한|기간/);
  });
  it('answers a numeric eligibility question with a decision', async () => {
    const a=await turn(engine(),'한 학기에 9학점 재수강 가능해?');
    expect(a.coreAnswer).toMatch(/아니요|불가|초과/);
    expect(a.coreAnswer).toMatch(/9학점/);
    expect(a.coreAnswer).toMatch(/6학점/);
  });
  it('does not substitute MS365 or certificates for MATLAB leave eligibility', async () => {
    const e=engine(); await turn(e,'MATLAB 무료로 쓸 수 있어?');
    const a=await turn(e,'휴학생도 사용할 수 있나?');
    expect(a.coreAnswer).toMatch(/MATLAB/);
    expect(a.coreAnswer).not.toMatch(/증명발급|Microsoft 365/);
    expect(a.lifeItems?.every(h=>h.item.id.includes('MATLAB'))).toBe(true);
  });
  it('does not apply undergraduate English exemption notices to graduates', async () => {
    const a=await turn(engine(),'나는 대학원생인데 영어교과 면제 신청 기간 알려줘');
    expect(a.coreAnswer).not.toMatch(/TOEIC 850|2026\.12\.04/);
    expect(a.coreAnswer).toMatch(/대학원|확인/);
  });
  it('blocks a false grade eligibility claim even with a valid citation', () => {
    const a=amap.get('DKU-2-1-2-ARTICLE-7')!;
    const r=validateGroundedOutput({output:{naturalExplanation:'B+ 과목도 재수강할 수 있어요.', referencedFactIds:['FACT-1'], cautionNote:'졸업유예자는 제외돼요.',followUpSuggestions:[]},retrievedArticles:[a],allArticleIds:new Set(amap.keys()),expectedScope:'undergraduate',allowedFactIds:['FACT-1']});
    expect(r.passed).toBe(false);
  });
  it('honors a validated LLM clarification request', () => {
    const rule=understandQuery({query:'내 경우는 어떨까?',state:createInitialDialogueState('x'),intent:'unknown',activeTopic:null,mentionedTopics:[],topicSwitched:false,entities:{}});
    const merged=validateAndMergePreRetrievalUnderstanding({ruleUnderstanding:rule,preLLM:{usedLLM:true,intent:'eligibility',topics:['retake'],needsClarification:true,clarificationQuestion:'기존 성적이 어떻게 되나요?',missingSlots:['기존 성적']}});
    expect(merged.needsClarification).toBe(true);
    expect(merged.clarificationQuestion).toContain('기존 성적');
  });
  it('preserves a validated LLM caution in the returned answer', async () => {
    const base=await turn(engine(),'재수강 기준을 자세히 설명해줘');
    const a=await enhanceAnswerWithLocalLLM({query:base.query,mode:'advanced-ai',llmStatus:'ready',modelId:'mock-validation-only',phase4Answer:base,allArticleIds:new Set(amap.keys()),generate:async()=>({text:JSON.stringify({naturalExplanation:'C+ 이하 과목은 재수강할 수 있어요. 성적은 A 이하로 평가돼요.',referencedFactIds:['FACT-1'],cautionNote:'학사학위취득유예자는 재수강할 수 없어요.',followUpSuggestions:[]}),latencyMs:1})});
    expect(a.localLLMMeta?.usedLocalLLM).toBe(true);
    expect(a.localLLMMeta?.naturalExplanation).toMatch(/유예자/);
  });
  it('clears a graduation deferral condition when the user corrects it', async () => {
    const e=engine(); await turn(e,'나는 졸업유예 중이야.'); await turn(e,'졸업유예 중이 아니야.');
    expect((await turn(e,'C+ 재수강 가능해?')).coreAnswer).toMatch(/^네/);
  });
  it('uses an explicit new article request instead of the previous citation', async () => {
    const e=engine(); await turn(e,'재수강 기준 알려줘');
    expect((await turn(e,'학칙 제33조 원문 보여줘')).primaryArticle?.id).toBe('DKU-2-1-1-ARTICLE-33');
  });
  it('does not let LLM analysis invent a user department', () => {
    const rule=understandQuery({query:'재수강 기준 알려줘',state:createInitialDialogueState('x'),intent:'explanation',activeTopic:'retake',mentionedTopics:['retake'],topicSwitched:false,entities:{}});
    const merged=validateAndMergePreRetrievalUnderstanding({ruleUnderstanding:rule,preLLM:{usedLLM:true,entities:{collegeOrDept:'의대'},topics:['retake']}});
    expect(merged.entities.collegeOrDept).toBeUndefined();
  });
  it('does not present an expired notice application window as current', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-12T10:00:00+09:00'));
    try {
      const a=await turn(engine(),'영어교과 면제 신청 기간 알려줘');
      expect(a.coreAnswer).not.toMatch(/2026\.12\.04|TOEIC 850/);
    } finally {vi.useRealTimers();}
  });
  it('a reset prevents a cancelled in-flight turn from restoring its old state', async () => {
    const e=engine();
    let release!: (a:StructuredAnswer)=>void;
    const delayed=new Promise<StructuredAnswer>(r=>{release=r;});
    const result=e.processTurn({conversationId:'test',query:'재수강 기준 알려줘',scope:'undergraduate'},()=>delayed);
    const rejected=expect(result).rejects.toThrow(/취소/);
    e.resetConversation('test'); release(await retrieve('재수강 기준 알려줘','undergraduate'));
    await rejected;
    expect(e.getState('test')?.turnCount).toBe(0);
  });
  it.each(['졸업유예 상태라면 재수강 가능해?','의대생 친구는 학점포기 가능해?'])('does not persist a hypothetical or third-party profile: %s', async question => {
    const e=engine(); await turn(e, question);
    const a=await turn(e,'나는 C+ 과목 재수강 가능해?');
    expect(a.conversationMeta?.persistentEntities?.isGraduationDeferred).not.toBe(true);
    expect(a.conversationMeta?.persistentEntities?.collegeOrDept).toBeUndefined();
  });
  it.each(['고마워','방금 답변 출처 보여줘'])('restores life sources after %s', async query => {
    const e=engine(); const a=await turn(e,'학교에서 엑셀 무료로 쓸 수 있어?'); const b=await turn(e,query);
    const restored=await turn(engine(),'방금 답변 출처 보여줘',{history:[{role:'user',text:a.query},{role:'assistant',text:a.coreAnswer,answer:a},{role:'user',text:query},{role:'assistant',text:b.coreAnswer,answer:b}]});
    expect(restored.coreAnswer).toMatch(/Microsoft 365|IT4U/);
  });
  it.each(['재수강은 B+ 과목도 신청할 수 있어요.','B+ 성적도 재수강 대상이에요.'])('blocks reordered false eligibility: %s', naturalExplanation => {
    const r=validateGroundedOutput({output:{naturalExplanation,referencedFactIds:['FACT-1'],cautionNote:'졸업유예자는 제외돼요.',followUpSuggestions:[]},retrievedArticles:[amap.get('DKU-2-1-2-ARTICLE-7')!],allArticleIds:new Set(amap.keys()),expectedScope:'undergraduate',allowedFactIds:['FACT-1']});
    expect(r.passed).toBe(false);
  });
  it('honors an explicit selector choice immediately after an utterance scope override', async () => {
    const e=engine(); await turn(e,'대학원 휴학 기준 알려줘');
    const a=await turn(e,'복학 기준 알려줘',{scope:'undergraduate',scopeOverride:true});
    expect(a.scope).toBe('undergraduate');
  });
  it('the actual personal notice route rejects graduate-only queries', async () => {
    const personal=new PersonalAgentController(new PersonalAcademicRepository(new MemoryStorageBackend()));
    expect(await personal.tryHandlePersonalTurn({conversationId:'test',query:'나는 대학원생인데 영어교과 면제 신청 기간 알려줘',scope:'undergraduate'})).toBeNull();
  });
  it('syncs a personal notice answer into an existing worker conversation before citing', async () => {
    const e=engine(); const first=await turn(e,'재수강 기준 알려줘');
    const personal=new PersonalAgentController(new PersonalAcademicRepository(new MemoryStorageBackend()));
    const notice=await personal.tryHandlePersonalTurn({conversationId:'test',query:'영어교과 면제 신청 기간 알려줘',scope:'undergraduate'});
    expect(notice).not.toBeNull();
    const a=await turn(e,'직전 답변 출처 보여줘',{history:[{role:'user',text:first.query},{role:'assistant',text:first.coreAnswer,answer:first},{role:'user',text:notice!.query},{role:'assistant',text:notice!.coreAnswer,answer:notice!}]});
    expect(a.coreAnswer).toMatch(/전자전기|영어교과/);
    expect(a.coreAnswer).not.toMatch(/재수강/);
  });
  it('resetting an executing tool plan cannot resurrect the agent state', async () => {
    const agent=new AgentOrchestrator(amap);
    let entered!:()=>void; const started=new Promise<void>(r=>{entered=r;});
    let release!:(a:StructuredAnswer)=>void; const delayed=new Promise<StructuredAnswer>(r=>{release=r;});
    const result=agent.tryHandleTurn({conversationId:'agent-reset',query:'학교에서 무료로 쓸 수 있는 학생 혜택 정리해줘',scope:'undergraduate',entities:{},retrieve:async()=>{entered();return delayed;}});
    await started;
    agent.resetSession('agent-reset'); release(await retrieve('무료 MS 365','undergraduate'));
    await result;
    expect(agent.getState('agent-reset')).toBeUndefined();
  });
});

describe('Storage read failures must never become empty writes', () => {
  it('rejects a mutation after a read error and preserves the stored snapshot', async () => {
    const memory=new MemoryStorageBackend(); const before=createEmptySnapshot(); before.profile.targetGpa=4.2; await memory.write(before);
    const repo=new PersonalAcademicRepository({read:async()=>{throw new Error('READ_FAILED');},write:s=>memory.write(s),clear:()=>memory.clear()});
    await expect(repo.updateProfile({majorTargetCredits:60})).rejects.toThrow('READ_FAILED');
    expect(await memory.read()).toEqual(before);
  });
});
