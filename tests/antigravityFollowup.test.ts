import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConversationEngine } from '../src/services/conversation/conversationEngine';
import { LexicalSearchEngine } from '../src/services/lexicalSearch';
import { LifeSearchEngine } from '../src/services/lifeSearch';
import { fuseHybridResults } from '../src/services/hybridSearch';
import { rerankCandidates } from '../src/services/retrieval/reranker';
import { buildStructuredResponse } from '../src/services/responseBuilder';
import { buildGroundedContext } from '../src/services/localLLM/contextBuilder';
import { cancelConversationRequests, requestFromWorker, type PendingWorkerRequest } from '../src/services/workerRequests';
import type { Article, AudienceScope, StructuredAnswer, TableRecord } from '../src/types/regulation';
import type { LifeItem } from '../src/types/life';
import { PersonalAgentController } from '../src/services/personal/personalAgent';
import { MemoryStorageBackend, PersonalAcademicRepository } from '../src/services/personal/personalDb';
import { getCompletedConversationHistory } from '../src/services/conversation/contextMemory';

const read = (name:string) => JSON.parse(fs.readFileSync(path.join(process.cwd(),'public/knowledge',name),'utf8'));
const articles:Article[]=read('articles.json'), life:LifeItem[]=read('life_items.json');
const amap=new Map(articles.map(a=>[a.id,a]));
const tmap=new Map((read('tables.json') as TableRecord[]).map(t=>[t.id,t]));
const lex=new LexicalSearchEngine(articles), lif=new LifeSearchEngine(life);
async function retrieve(query:string,scope:AudienceScope) {
  const hits=rerankCandidates(fuseHybridResults(lex.search(query,scope,20),[],{topK:15}),amap,{query,scope,topK:10});
  const answer=buildStructuredResponse({query,scope,hits,mode:'lexical-only',latencyMs:1,articleMap:amap,tableMap:tmap});
  answer.lifeItems=lif.search(query,null,{topK:5});
  return answer;
}
const makeEngine=()=>new ConversationEngine(amap,tmap,life);
const turn=(e:ConversationEngine,query:string)=>e.processTurn({conversationId:'test',query,scope:'undergraduate'},retrieve);
function deferred<T>() {
  let resolve!:(value:T)=>void;
  const promise=new Promise<T>(r=>{resolve=r;});
  return {promise,resolve};
}

describe('Cancellation preserves committed dialogue and rejects invisible results',()=>{
  it('cancels an entered retrieval without losing the last completed topic, sources or profile',async()=>{
    const e=makeEngine(); await turn(e,'학교에서 엑셀 무료로 쓸 수 있어?');
    const before=structuredClone(e.getState('test'));
    const started=deferred<void>(), delayed=deferred<StructuredAnswer>();
    const pending=e.processTurn({conversationId:'test',query:'나는 졸업유예 중인데 재수강할 수 있어?',scope:'undergraduate'},async()=>{started.resolve();return delayed.promise;});
    const rejected=expect(pending).rejects.toThrow(/취소/);
    await started.promise;
    e.cancelPendingTurn('test');
    expect(e.getState('test')).toEqual(before);
    const latest=await turn(e,'휴학생도 사용할 수 있나?');
    expect(latest.coreAnswer).toMatch(/Microsoft 365/);
    const after=structuredClone(e.getState('test'));
    delayed.resolve(await retrieve('재수강 기준','undergraduate'));
    await rejected;
    expect(e.getState('test')).toEqual(after);
  });
  it('a later turn automatically prevents an older entered retrieval from committing',async()=>{
    const e=makeEngine(), started=deferred<void>(), delayed=deferred<StructuredAnswer>();
    const pending=e.processTurn({conversationId:'test',query:'재수강 기준 알려줘',scope:'undergraduate'},async()=>{started.resolve();return delayed.promise;});
    const rejected=expect(pending).rejects.toThrow(/취소/);
    await started.promise;
    await turn(e,'학교에서 엑셀 무료로 쓸 수 있어?');
    const before=structuredClone(e.getState('test'));
    delayed.resolve(await retrieve('재수강 기준','undergraduate'));
    await rejected;
    expect(e.getState('test')).toEqual(before);
  });
  it('failed retrieval cannot commit a partially interpreted profile',async()=>{
    const e=makeEngine(); await turn(e,'학교에서 엑셀 무료로 쓸 수 있어?');
    const before=structuredClone(e.getState('test'));
    await expect(e.processTurn({conversationId:'test',query:'의대인데 학점포기 가능해?',scope:'undergraduate'},async()=>{throw new Error('RETRIEVAL_FAILED');})).rejects.toThrow('RETRIEVAL_FAILED');
    expect(e.getState('test')).toEqual(before);
  });
  it('cancelling generation restores the last answer that was actually displayed',async()=>{
    const e=makeEngine(); const visible=await turn(e,'학교에서 엑셀 무료로 쓸 수 있어?');
    await turn(e,'재수강 기준 알려줘'); // Search finished, but its LLM explanation has not been displayed.
    e.cancelPendingTurn('test',[{role:'user',text:visible.query},{role:'assistant',text:visible.coreAnswer,answer:visible}]);
    const a=await turn(e,'휴학생도 사용할 수 있나?');
    expect(a.coreAnswer).toMatch(/Microsoft 365/);
  });
  it('the shared UI cancellation transport rejects immediately and invalidates the real engine',async()=>{
    const e=makeEngine(); await turn(e,'학교에서 엑셀 무료로 쓸 수 있어?');
    const before=structuredClone(e.getState('test'));
    const pending=new Map<string,PendingWorkerRequest<StructuredAnswer>>();
    const sessions=new Map<string,string|undefined>([['request','test']]);
    const started=deferred<void>(), delayed=deferred<StructuredAnswer>();
    let completion!:Promise<void>;
    const worker={postMessage(message:unknown) {
      const m=message as {type:string;conversationId:string};
      if(m.type==='SEARCH') completion=e.processTurn({conversationId:'test',query:'재수강 기준 알려줘',scope:'undergraduate'},async()=>{started.resolve();return delayed.promise;})
        .then(a=>{pending.get('request')?.resolve(a);},error=>{pending.get('request')?.reject(error);});
      if(m.type==='CANCEL_PENDING_TURN') e.cancelPendingTurn(m.conversationId);
      if(m.type==='RESET_CONVERSATION') e.resetConversation(m.conversationId);
    }};
    const request=requestFromWorker(worker,pending,{type:'SEARCH',requestId:'request'},1000);
    const rejected=expect(request).rejects.toThrow(/취소/);
    await started.promise;
    cancelConversationRequests(worker,pending,sessions,'test');
    await rejected;
    expect(pending.size).toBe(0);
    expect(e.getState('test')).toEqual(before);
    delayed.resolve(await retrieve('재수강 기준','undergraduate')); await completion;
    expect(e.getState('test')).toEqual(before);
  });
  it('cancelling one conversation does not reject another conversation request',async()=>{
    const pending=new Map<string,PendingWorkerRequest<string>>();
    const sessions=new Map<string,string|undefined>([['a','first'],['b','second']]);
    const worker={postMessage:()=>{}};
    const a=requestFromWorker(worker,pending,{requestId:'a'},1000);
    const b=requestFromWorker(worker,pending,{requestId:'b'},1000);
    const rejected=expect(a).rejects.toThrow(/취소/);
    cancelConversationRequests(worker,pending,sessions,'first');
    await rejected;
    expect(pending.has('b')).toBe(true);
    pending.get('b')!.resolve('second result');
    await expect(b).resolves.toBe('second result');
  });
  it('does not replay an unanswered cancelled user profile after reload',async()=>{
    const e=makeEngine();
    const a=await e.processTurn({conversationId:'test',query:'C+ 재수강 가능해?',scope:'undergraduate',history:[{role:'user',text:'나는 졸업유예 중이야'}]},retrieve);
    expect(a.coreAnswer).toMatch(/^네/);
    expect(a.conversationMeta?.persistentEntities?.isGraduationDeferred).not.toBe(true);
  });
  it('sends only answered turns to model query understanding',async()=>{
    const visible=await turn(makeEngine(),'학교에서 엑셀 무료로 쓸 수 있어?');
    const complete=[{role:'user' as const,text:visible.query},{role:'assistant' as const,text:visible.coreAnswer,answer:visible}];
    const history=[{role:'user' as const,text:'나는 의대생이야'},...complete,{role:'user' as const,text:'나는 졸업유예 중이야'}];
    expect(getCompletedConversationHistory(history)).toEqual(complete);
  });
  it('cancelling an invisible first turn after reload retains restored completed chat',async()=>{
    const visible=await turn(makeEngine(),'학교에서 엑셀 무료로 쓸 수 있어?');
    const history=[{role:'user' as const,text:visible.query},{role:'assistant' as const,text:visible.coreAnswer,answer:visible}];
    const e=makeEngine();
    await e.processTurn({conversationId:'test',query:'재수강 기준 알려줘',scope:'undergraduate',history},retrieve);
    e.cancelPendingTurn('test',history);
    const a=await turn(e,'휴학생도 사용할 수 있나?');
    expect(a.coreAnswer).toMatch(/Microsoft 365/);
  });
  it('does not apply an orphaned user profile to a later successful personal answer',async()=>{
    const personal=new PersonalAgentController(new PersonalAcademicRepository(new MemoryStorageBackend()));
    const answer=(await personal.tryHandlePersonalTurn({conversationId:'test',query:'내 누적 평점 알려줘',scope:'undergraduate'}))!;
    const a=await makeEngine().processTurn({conversationId:'test',query:'C+ 재수강 가능해?',scope:'undergraduate',history:[{role:'user',text:'나는 졸업유예 중이야'},{role:'user',text:'내 누적 평점 알려줘'},{role:'assistant',text:answer.coreAnswer,answer}]},retrieve);
    expect(a.coreAnswer).toMatch(/^네/);
  });
  it('rolls back an invisible equal-text answer by turn identity rather than content',async()=>{
    const e=makeEngine(); const visible=await turn(e,'안녕');
    // A separate turn with the same text still carries a different identity.
    await turn(e,'안녕');
    const a=e.getState('test')!;
    expect(a.turnCount).toBe(2);
    e.cancelPendingTurn('test',[{role:'user',text:'안녕'},{role:'assistant',text:visible.coreAnswer,answer:visible}]);
    expect(e.getState('test')?.turnCount).toBe(1);
  });
  it('a visible personal answer does not roll back an earlier completed engine answer',async()=>{
    const e=makeEngine(); const visible=await turn(e,'학교에서 엑셀 무료로 쓸 수 있어?');
    const personal=new PersonalAgentController(new PersonalAcademicRepository(new MemoryStorageBackend()));
    const answer=(await personal.tryHandlePersonalTurn({conversationId:'test',query:'내 누적 평점 알려줘',scope:'undergraduate'}))!;
    e.cancelPendingTurn('test',[{role:'user',text:visible.query},{role:'assistant',text:visible.coreAnswer,answer:visible},{role:'user',text:answer.query},{role:'assistant',text:answer.coreAnswer,answer}]);
    expect(e.getState('test')?.turnCount).toBe(1);
    expect(e.getState('test')?.lastTurnId).toBe(visible.conversationMeta?.turnId);
  });
  it('restores the visible GPA agent plan after cancelling its replacement',async()=>{
    const e=makeEngine();
    const visible=await turn(e,'현재 90학점 평점 3.5인데 남은 30학점으로 목표 평점 3.8 가능해?');
    expect(visible.agentMeta?.executionStatus).toBe('completed');
    const started=deferred<void>(), delayed=deferred<StructuredAnswer>();
    const pending=e.processTurn({conversationId:'test',query:'학교에서 무료로 쓸 수 있는 학생 혜택 정리해줘',scope:'undergraduate'},async()=>{started.resolve();return delayed.promise;});
    const rejected=expect(pending).rejects.toThrow(/취소/);
    await started.promise;
    e.cancelPendingTurn('test');
    delayed.resolve(await retrieve('무료 MS 365','undergraduate')); await rejected;
    const a=await turn(e,'아니 목표 평점 3.9로 다시 계산해줘');
    expect(a.agentMeta?.executionStatus).toBe('completed');
    // (3.9 * 120 - 3.5 * 90) / 30 = 5.10: the visible plan's inputs were preserved.
    expect(a.coreAnswer).toMatch(/5\.10/);
    expect(a.agentMeta?.executedSteps.some(step => step.toolId === 'calculateTargetGPA')).toBe(true);
  });
});

describe('Hypothetical and negative profile statements',()=>{
  it.each(['만약 의대인데 학점포기 가능해?','의대인데 가능한 상황을 가정하면?','만약 졸업유예 중인데 재수강 가능해?','졸업유예자인 경우라고 치고 재수강 가능해?'])(
    'does not retain a hypothetical profile: %s',async query=>{
      const e=makeEngine(); await turn(e,query);
      const a=await turn(e,'나는 C+ 과목 재수강 가능해?');
      expect(a.conversationMeta?.persistentEntities?.collegeOrDept).toBeUndefined();
      expect(a.conversationMeta?.persistentEntities?.isGraduationDeferred).not.toBe(true);
      expect(a.coreAnswer).toMatch(/^네/);
    });
  it.each([['의대인데 학점포기 돼?','아니 의대생은 아니야'],['나는 의과대학 학생이야','의대생이 아닙니다']])(
    'removes a negated affiliation including an alias: %s / %s',async(first,correction)=>{
      const e=makeEngine(); await turn(e,first); await turn(e,correction);
      const a=await turn(e,'학점포기 가능해?');
      expect(a.conversationMeta?.persistentEntities?.collegeOrDept).toBeUndefined();
      expect(a.coreAnswer).not.toMatch(/의대 학생은|의과대학 학생은/);
    });
  it('a question about cancelling retake does not cancel the user graduation deferral',async()=>{
    const e=makeEngine(); await turn(e,'나는 졸업유예 중이야');
    await turn(e,'졸업유예 중인데 재수강 취소할 수 있어?');
    const a=await turn(e,'C+ 과목 재수강 가능해?');
    expect(a.conversationMeta?.persistentEntities?.isGraduationDeferred).toBe(true);
    expect(a.coreAnswer).toMatch(/불가|불허/);
  });
});

describe('Expired notice policy must not carry expired application instructions',()=>{
  afterEach(()=>vi.useRealTimers());
  it.each(['영어교과 면제받으면 부족한 졸업학점도 채워져?','영어교과 면제 취득학점 인정 여부와 신청 일정을 알려줘','영어교과 면제하면 취득학점은 인정돼? 언제 신청할 수 있어?'])(
    'retains only credit policy and explicitly marks unavailable current dates: %s',async query=>{
      vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-12T10:00:00+09:00'));
      const a=await turn(makeEngine(),query);
      expect(a.coreAnswer).toMatch(/취득학점.*부여되지 않/);
      expect(a.coreAnswer).toMatch(/과거|마감|종료/);
      const displayed=[a.coreAnswer,...a.conditions,...a.additionalNotes].join(' ');
      expect(displayed).not.toMatch(/2026\.12\.04|12\.11|공인영어 입력 및 조회/);
      const ctx=buildGroundedContext(query,a);
      expect(ctx.ok).toBe(true);
      expect(ctx.userPrompt).not.toMatch(/2026\.12\.04|2026-12-11|공인영어 입력 및 조회/);
      expect(ctx.userPrompt).toMatch(/과거|마감|종료/);
      if(/일정|언제/.test(query)) {
        expect(a.conversationMeta?.understanding?.requestedFacts).toContain('신청 기한');
        expect(a.conversationMeta?.evidenceSufficiency?.unsupportedFacts).toContain('신청 기한');
        expect(a.coreAnswer).toMatch(/최신.*확인|현재.*확인/);
      }
    });
  it.each(['영어교과 면제받으면 부족한 졸업학점도 채워져?','영어교과 면제 취득학점 인정 여부와 신청 일정을 알려줘'])(
    'the actual personal-first route also sanitizes expired cards: %s',async query=>{
      vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-12T10:00:00+09:00'));
      const personal=new PersonalAgentController(new PersonalAcademicRepository(new MemoryStorageBackend()));
      const a=await personal.tryHandlePersonalTurn({conversationId:'test',query,scope:'undergraduate'});
      expect(a).not.toBeNull();
      expect(a!.coreAnswer).toMatch(/취득학점.*부여되지 않/);
      const displayed=JSON.stringify({core:a!.coreAnswer,conditions:a!.conditions,card:a!.agentMeta?.interactiveCard});
      expect(displayed).toMatch(/마감|과거/);
      expect(displayed).not.toMatch(/2026\.12\.04|2026-12-11|공인영어 입력 및 조회/);
      expect(displayed).toMatch(/최신.*확인/);
    });
});
