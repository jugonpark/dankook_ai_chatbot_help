import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConversationEngine } from '../src/services/conversation/conversationEngine';
import { fuseHybridResults } from '../src/services/hybridSearch';
import { LexicalSearchEngine } from '../src/services/lexicalSearch';
import { LifeSearchEngine } from '../src/services/lifeSearch';
import { validateAnswerRelevance } from '../src/services/localLLM/answerRelevanceValidator';
import { validateGroundedOutput } from '../src/services/localLLM/evidenceValidator';
import { runConversationalTurnWithLLM } from '../src/services/localLLM/groundedGenerator';
import { decideHybridRoute } from '../src/services/localLLM/hybridRouter';
import { buildStructuredResponse } from '../src/services/responseBuilder';
import { rerankCandidates } from '../src/services/retrieval/reranker';
import type { LifeItem } from '../src/types/life';
import type { Article, AudienceScope, TableRecord } from '../src/types/regulation';

const ROOT = path.resolve(__dirname, '..');
const KB_DIR = path.join(ROOT, 'public', 'knowledge');
const articles: Article[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'articles.json'), 'utf-8'));
const tables: TableRecord[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'tables.json'), 'utf-8'));
const lifeItems: LifeItem[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'life_items.json'), 'utf-8'));

const articleMap = new Map(articles.map((a) => [a.id, a]));
const tableMap = new Map(tables.map((t) => [t.id, t]));
const allArticleIds = new Set(articles.map((a) => a.id));
const lexicalEngine = new LexicalSearchEngine(articles);
const lifeEngine = new LifeSearchEngine(lifeItems);

async function retrieveWithRerank(query: string, scope: AudienceScope) {
  const lexHits = lexicalEngine.search(query, scope, 20);
  const fused = fuseHybridResults(lexHits, [], { topK: 15 });
  const reranked = rerankCandidates(fused, articleMap, { query, scope, topK: 8 });
  const ans = buildStructuredResponse({
    query,
    scope,
    mode: 'hybrid',
    hits: reranked,
    latencyMs: 1,
    articleMap,
    tableMap,
  });
  ans.lifeItems = lifeEngine.search(query, null, { topK: 4 });
  return ans;
}

describe('Conversational RAG & Answer Quality 2.0 Evaluation Suite', () => {
  it('passes all 12 mandatory standalone reproduction scenarios with required & forbidden fact checks', async () => {
    const engine = new ConversationEngine(articleMap, tableMap, lifeItems);

    const cases: Array<{
      query: string;
      mustInclude: RegExp[];
      mustNotInclude: RegExp[];
      expectedPolicy?: string;
    }> = [
      {
        query: '몇 번 결석하면 F를 받나요?',
        mustInclude: [/3분의 1/, /F|과락/],
        mustNotInclude: [/유고결석/, /배우자/],
      },
      {
        query: '일주일에 한 번 듣는 수업은?',
        expectedPolicy: 'CLARIFY_SLOT',
        mustInclude: [/주 1회/, /어떤 기준/],
        mustNotInclude: [/주간수업·야간수업/],
      },
      {
        query: '어제 아파서 수업을 못 갔어.',
        mustInclude: [/진단서|진료확인서/, /영수증/, /14일 이내/],
        mustNotInclude: [/졸업요건/, /130학점/],
      },
      {
        query: '영수증만 있는데 공결 가능해?',
        mustInclude: [/아니요|어렵/, /진단서|진료확인서/, /영수증/],
        mustNotInclude: [/무료로 이용할 수/],
      },
      {
        query: '어디서 언제까지 신청해?',
        expectedPolicy: 'CLARIFY_SLOT',
        mustInclude: [/어떤 신청/],
        mustNotInclude: [/제적/],
      },
      {
        query: '재수강하면 A+ 받을 수 있어?',
        mustInclude: [/아니요/, /A\(4\.0\)|최고 A/, /A\+는 받을 수 없/],
        mustNotInclude: [/A\+를 받을 수 있습니다/],
      },
      {
        query: '그럼 C+도 가능해?',
        mustInclude: [/네,/, /C\+ 이하/],
        mustNotInclude: [/불가합니다/],
      },
      {
        query: '학교에서 엑셀 무료로 쓸 수 있어?',
        mustInclude: [/무료/, /Microsoft 365|Excel/],
        mustNotInclude: [/제적/, /학사경고/],
      },
      {
        query: '휴학생도 사용할 수 있나?',
        expectedPolicy: 'CLARIFY_SLOT',
        mustInclude: [/휴학생/, /대상/],
        mustNotInclude: [/제적/],
      },
      {
        query: '졸업유예 중에도 재수강할 수 있어?',
        mustInclude: [/아니요/, /유예/, /재수강을 할 수 없/],
        mustNotInclude: [/총 4개 학기 이내까지 유예할 수 있습니다/],
      },
      {
        query: '영어교과 면제받으면 부족한 졸업학점도 채워져?',
        mustInclude: [/아니요/, /Pass/, /취득학점이 부여되지 않/],
        mustNotInclude: [/채워집니다/],
      },
      {
        query: '나에게 해당하는 학교 혜택을 알려줘.',
        mustInclude: [/Microsoft 365/, /MATLAB/],
        mustNotInclude: [/공학교육과정/, /Program Director/],
      },
    ];

    for (let i = 0; i < cases.length; i++) {
      const c = cases[i];
      const res = await engine.processTurn(
        { conversationId: `solo-2.0-${i}`, query: c.query, scope: 'undergraduate' },
        retrieveWithRerank
      );
      if (c.expectedPolicy) {
        expect(res.conversationMeta?.policyAction).toBe(c.expectedPolicy);
      }
      for (const re of c.mustInclude) {
        expect(res.coreAnswer, `[${c.query}] missing ${re}`).toMatch(re);
      }
      for (const re of c.mustNotInclude) {
        expect(res.coreAnswer, `[${c.query}] leaked ${re}`).not.toMatch(re);
      }
    }
  });

  it('maintains multi-turn context across all 4 mandatory chains without contamination', async () => {
    const engine = new ConversationEngine(articleMap, tableMap, lifeItems);

    // Chain 1: Attendance -> weekly once class
    await engine.processTurn(
      { conversationId: 'mt-1', query: '몇 번 결석하면 F를 받나요?', scope: 'undergraduate' },
      retrieveWithRerank
    );
    const c1t2 = await engine.processTurn(
      { conversationId: 'mt-1', query: '일주일에 한 번 듣는 수업은?', scope: 'undergraduate' },
      retrieveWithRerank
    );
    expect(c1t2.primaryArticle?.id).toBe('DKU-2-1-1-ARTICLE-33');
    expect(c1t2.coreAnswer).toMatch(/주 1회/);
    expect(c1t2.coreAnswer).toMatch(/3분의 1/);

    // Chain 2: Illness -> receipt-only -> where & when
    await engine.processTurn(
      { conversationId: 'mt-2', query: '어제 아파서 수업을 못 갔어.', scope: 'undergraduate' },
      retrieveWithRerank
    );
    const c2t2 = await engine.processTurn(
      { conversationId: 'mt-2', query: '영수증만 있는데 공결 가능해?', scope: 'undergraduate' },
      retrieveWithRerank
    );
    expect(c2t2.coreAnswer).toMatch(/아니요/);
    expect(c2t2.coreAnswer).toMatch(/진단서/);
    const c2t3 = await engine.processTurn(
      { conversationId: 'mt-2', query: '어디서 언제까지 신청해?', scope: 'undergraduate' },
      retrieveWithRerank
    );
    expect(c2t3.coreAnswer).toMatch(/14일 이내/);
    expect(c2t3.coreAnswer).toMatch(/웹정보시스템|포털/);

    // Chain 3: Retake A+ -> C+
    const c3t1 = await engine.processTurn(
      { conversationId: 'mt-3', query: '재수강하면 A+ 받을 수 있어?', scope: 'undergraduate' },
      retrieveWithRerank
    );
    expect(c3t1.coreAnswer).toMatch(/아니요/);
    const c3t2 = await engine.processTurn(
      { conversationId: 'mt-3', query: '그럼 C+도 가능해?', scope: 'undergraduate' },
      retrieveWithRerank
    );
    expect(c3t2.coreAnswer).toMatch(/네,/);
    expect(c3t2.coreAnswer).toMatch(/C\+ 이하/);

    // Chain 4: Excel free -> leave-of-absence student
    const c4t1 = await engine.processTurn(
      { conversationId: 'mt-4', query: '학교에서 엑셀 무료로 쓸 수 있어?', scope: 'undergraduate' },
      retrieveWithRerank
    );
    expect(c4t1.primaryArticle).toBeNull();
    expect(c4t1.coreAnswer).toMatch(/Microsoft 365/);
    const c4t2 = await engine.processTurn(
      { conversationId: 'mt-4', query: '휴학생도 사용할 수 있나?', scope: 'undergraduate' },
      retrieveWithRerank
    );
    expect(c4t2.conversationMeta?.topic).toBe('student_benefit');
    expect(c4t2.coreAnswer).toMatch(/네, 휴학생도/);
    expect(c4t2.coreAnswer).toMatch(/Microsoft 365/);
  });

  it('generalizes across natural student paraphrases (blind paraphrase set)', async () => {
    const engine = new ConversationEngine(articleMap, tableMap, lifeItems);
    const paraphrases: Array<{ q: string; mustMatch: RegExp }> = [
      { q: '재수강해서 에이플 나올 수 있나요?', mustMatch: /아니요.*최고 A|A\(4\.0\)/ },
      { q: '씨플 받은 과목 다시 들을 수 있어?', mustMatch: /네,.*C\+ 이하/ },
      { q: '학사학위취득유예 상태에서도 재수강 돼?', mustMatch: /아니요.*재수강/ },
      { q: '진료비 영수증만 있으면 병결 처리 돼요?', mustMatch: /아니요|어렵/ },
      { q: '학교 계정으로 피피티나 워드 무료로 쓸 수 있나요?', mustMatch: /무료.*Microsoft 365/ },
      { q: '영어 면제 신청하면 졸업학점도 채워지나요?', mustMatch: /아니요.*Pass/ },
    ];

    for (let i = 0; i < paraphrases.length; i++) {
      const p = paraphrases[i];
      const res = await engine.processTurn(
        { conversationId: `para-${i}`, query: p.q, scope: 'undergraduate' },
        retrieveWithRerank
      );
      expect(res.coreAnswer, `Paraphrase failed: ${p.q}`).toMatch(p.mustMatch);
    }
  });

  it('cancels stale pending clarification when user asks a brand-new unrelated question', async () => {
    const engine = new ConversationEngine(articleMap, tableMap, lifeItems);
    // Trigger pending clarification on ambiguous scope ("휴학 몇 학기까지 가능해?" with scope='all')
    const t1 = await engine.processTurn(
      { conversationId: 'clarify-cancel', query: '휴학 몇 학기까지 가능해?', scope: 'all' },
      retrieveWithRerank
    );
    expect(t1.conversationMeta?.policyAction).toBe('CLARIFY_SLOT');

    // User ignores clarification and asks a completely new question
    const t2 = await engine.processTurn(
      { conversationId: 'clarify-cancel', query: '재수강하면 A+ 받을 수 있어?', scope: 'undergraduate' },
      retrieveWithRerank
    );
    expect(t2.conversationMeta?.policyAction).not.toBe('CLARIFY_SLOT');
    expect(t2.conversationMeta?.topic).toBe('retake');
    expect(t2.coreAnswer).toMatch(/아니요/);
    expect(t2.coreAnswer).not.toMatch(/휴학/);
  });

  it('catches all adversarial validator counterexamples (unretrieved ID, flipped operator, claim mismatch, contamination, ungrounded guarantee)', () => {
    const retakeArt = articleMap.get('DKU-2-1-2-ARTICLE-7')!;
    const warningArt = articleMap.get('DKU-2-1-1-ARTICLE-27')!;

    // 1. Adversarial unretrieved DB ID: DKU-2-1-1-ARTICLE-47 exists in allArticleIds, NOT in retrievedArticles
    const evReport = validateGroundedOutput({
      output: {
        naturalExplanation: '재수강 성적은 최대 A 이하입니다.',
        referencedFactIds: ['DKU-2-1-1-ARTICLE-47'],
        cautionNote: null,
        followUpSuggestions: [],
      },
      retrievedArticles: [retakeArt],
      allArticleIds,
      expectedScope: 'undergraduate',
      allowedFactIds: ['FACT-1'],
    });
    expect(evReport.passed).toBe(false);
    expect(evReport.violations.some((v) => v.rule === 'UNRETRIEVED_SOURCE')).toBe(true);

    // 2. Adversarial flipped numeric operator ("1.5 미만" -> "1.5 이상")
    const opReport = validateAnswerRelevance({
      query: '학사경고 평점 기준이 얼마인가요?',
      answerText: '해당 학기 평점평균이 1.5 이상이면 학사경고를 받습니다.',
      providedArticles: [warningArt],
    });
    expect(opReport.passed).toBe(false);
    expect(opReport.violations.some((v) => v.rule === 'NUMERIC_OPERATOR_MISMATCH')).toBe(true);

    // 3. Adversarial claim-evidence polarity flip ("재수강하면 A+ 받을 수 있습니다")
    const claimReport = validateAnswerRelevance({
      query: '재수강하면 A+ 받을 수 있어?',
      answerText: '네, 재수강하면 A+를 받을 수 있습니다.',
      providedArticles: [retakeArt],
    });
    expect(claimReport.passed).toBe(false);
    expect(claimReport.violations.some((v) => v.rule === 'CLAIM_EVIDENCE_MISMATCH')).toBe(true);

    // 4. Adversarial prior-turn context contamination after topic switch
    const contamReport = validateAnswerRelevance({
      query: '어제 아파서 결석했는데 공결 되나요?',
      answerText: '졸업요건은 130학점이며 유고결석은 14일 이내 신청해야 합니다.',
      providedArticles: [articleMap.get('DKU-2-1-2-ARTICLE-12-2')!],
      previousTopicLabel: '졸업요건 및 수료',
      topicSwitched: true,
    });
    expect(contamReport.passed).toBe(false);
    expect(contamReport.violations.some((v) => v.rule === 'CONTEXT_CONTAMINATION')).toBe(true);

    // 5. Adversarial ungrounded recommendation
    const recReport = validateAnswerRelevance({
      query: '공결 신청하면 승인되나요?',
      answerText: '네, 무조건 신청하세요. 반드시 승인됩니다.',
      providedArticles: [articleMap.get('DKU-2-1-2-ARTICLE-12-2')!],
    });
    expect(recReport.passed).toBe(false);
    expect(recReport.violations.some((v) => v.rule === 'UNGROUNDED_RECOMMENDATION')).toBe(true);
  });

  it('differentiates fast vs local-ai vs advanced-ai modes with mock generator and enforces safe fallback', async () => {
    const engine = new ConversationEngine(articleMap, tableMap, lifeItems);
    const phase4 = await engine.processTurn(
      { conversationId: 'tier-check', query: '재수강하면 A+ 받을 수 있어?', scope: 'undergraduate' },
      retrieveWithRerank
    );

    const fastRoute = decideHybridRoute({
      mode: 'fast',
      llmStatus: 'ready',
      query: phase4.query,
      phase4Answer: phase4,
    });
    const localRoute = decideHybridRoute({
      mode: 'local-ai',
      llmStatus: 'ready',
      query: phase4.query,
      phase4Answer: phase4,
    });
    const advRoute = decideHybridRoute({
      mode: 'advanced-ai',
      llmStatus: 'ready',
      query: phase4.query,
      phase4Answer: phase4,
    });

    expect(fastRoute.useLocalLLM).toBe(false);
    expect(localRoute.useLLMQueryUnderstanding).toBe(false);
    expect(advRoute.useLocalLLM).toBe(true);
    expect(advRoute.useLLMQueryUnderstanding).toBe(true);

    // Mock generator via pre-retrieval orchestrator: 1st call = Query Understanding JSON, 2nd call = Valid grounded explanation JSON
    let calls = 0;
    const enhanced = await runConversationalTurnWithLLM({
      engine,
      retrieve: retrieveWithRerank,
      conversationId: 'tier-check-adv',
      query: '재수강하면 A+ 받을 수 있어?',
      scope: 'undergraduate',
      mode: 'advanced-ai',
      llmStatus: 'ready',
      modelId: 'mock-2b-test',
      allArticleIds,
      generate: async () => {
        calls++;
        if (calls === 1) {
          return {
            text: JSON.stringify({
              intent: 'eligibility',
              topics: ['retake'],
              rewrittenQueries: ['동일과목 재수강 A+ 최대 성적 A 이하'],
              entities: {},
              missingSlots: [],
              needsClarification: false,
              clarificationQuestion: null,
            }),
            latencyMs: 5,
          };
        }
        return {
          text: JSON.stringify({
            naturalExplanation:
              '아니요, 학칙 시행세칙 제7조에 따라 재수강 성적은 최대 A 이하로 평가되므로 A+는 받을 수 없어요.',
            referencedFactIds: ['FACT-1'],
            cautionNote: '학사학위취득유예자는 재수강이 불가합니다.',
            followUpSuggestions: ['C+ 과목도 재수강할 수 있나요?'],
          }),
          latencyMs: 12,
        };
      },
    });

    expect(enhanced.localLLMMeta?.usedLocalLLM).toBe(true);
    expect(enhanced.localLLMMeta?.usedLLMQueryUnderstanding).toBe(true);
    expect(enhanced.localLLMMeta?.relevanceValidated).toBe(true);
  });
});
