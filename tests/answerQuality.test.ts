import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConversationEngine } from '../src/services/conversation/conversationEngine';
import { fuseHybridResults } from '../src/services/hybridSearch';
import { LexicalSearchEngine } from '../src/services/lexicalSearch';
import { LifeSearchEngine } from '../src/services/lifeSearch';
import { validateAnswerStyle } from '../src/services/localLLM/answerStyleValidator';
import { enhanceAnswerWithLocalLLM } from '../src/services/localLLM/groundedGenerator';
import { buildStructuredResponse } from '../src/services/responseBuilder';
import type { LifeItem } from '../src/types/life';
import type { Article, AudienceScope, TableRecord } from '../src/types/regulation';

const KB_DIR = path.resolve(__dirname, '../public/knowledge');
const articles: Article[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'articles.json'), 'utf-8'));
const tables: TableRecord[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'tables.json'), 'utf-8'));
const lifeItems: LifeItem[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'life_items.json'), 'utf-8'));

const articleMap = new Map(articles.map((a) => [a.id, a]));
const tableMap = new Map(tables.map((t) => [t.id, t]));
const allArticleIds = new Set(articles.map((a) => a.id));
const lexicalEngine = new LexicalSearchEngine(articles);
const lifeEngine = new LifeSearchEngine(lifeItems);

async function delegateRetrieve(query: string, scope: AudienceScope) {
  const lexHits = lexicalEngine.search(query, scope, 20);
  const fused = fuseHybridResults(lexHits, [], { topK: 8 });
  const ans = buildStructuredResponse({
    query,
    scope,
    mode: 'lexical-only',
    hits: fused,
    latencyMs: 2,
    articleMap,
    tableMap,
  });
  ans.lifeItems = lifeEngine.search(query, null, { topK: 4 });
  return ans;
}

describe('Phase 5.6: 12-Turn Real User Dialogue Quality Sequence', () => {
  it('handles all 12 Section-13 prompts cleanly without unrelated citations, unrelated services, or duplicate follow-ups', async () => {
    const engine = new ConversationEngine(articleMap);
    const cid = 'phase56-12turn';

    // 1. 안녕
    const t1 = await engine.processTurn({ conversationId: cid, query: '안녕', scope: 'undergraduate' }, delegateRetrieve);
    expect(t1.conversationMeta?.policyAction).toBe('GREET');
    expect(t1.primaryArticle).toBeNull();

    // 2. 너는 어떤 챗봇이야?
    const t2 = await engine.processTurn({ conversationId: cid, query: '너는 어떤 챗봇이야?', scope: 'undergraduate' }, delegateRetrieve);
    expect(t2.conversationMeta?.policyAction).toBe('GREET');
    expect(t2.primaryArticle).toBeNull();
    expect(t2.coreAnswer).toContain('단국學칙 AI');

    // 3. C+도 재수강 돼?
    const t3 = await engine.processTurn({ conversationId: cid, query: 'C+도 재수강 돼?', scope: 'undergraduate' }, delegateRetrieve);
    expect(t3.primaryArticle?.id).toBe('DKU-2-1-2-ARTICLE-7');
    // No unrelated articles like 재입학, no 증명서 발급 life items, no duplicate "C+ 과목도 재수강..." follow-up
    expect(t3.secondaryArticles.some((a) => a.article_title.includes('재입학'))).toBe(false);
    expect((t3.lifeItems ?? []).some((h) => h.item.type === 'campus_service')).toBe(false);
    expect(t3.suggestedQuestions.some((q) => q.includes('C+'))).toBe(false);

    // 4. 그럼 몇 학점까지?
    const t4 = await engine.processTurn({ conversationId: cid, query: '그럼 몇 학점까지?', scope: 'undergraduate' }, delegateRetrieve);
    expect(t4.primaryArticle?.id).toBe('DKU-2-1-2-ARTICLE-7');
    expect(t4.coreAnswer).toContain('6학점');

    // 5. A+ 받을 수 있어?
    const t5 = await engine.processTurn({ conversationId: cid, query: 'A+ 받을 수 있어?', scope: 'undergraduate' }, delegateRetrieve);
    expect(t5.primaryArticle?.id).toBe('DKU-2-1-2-ARTICLE-7');
    expect(t5.coreAnswer).toContain('A(4.0) 이하');

    // 6. 졸업유예 중에도 돼?
    const t6 = await engine.processTurn({ conversationId: cid, query: '졸업유예 중에도 돼?', scope: 'undergraduate' }, delegateRetrieve);
    expect(t6.primaryArticle?.id).toBe('DKU-2-1-2-ARTICLE-7');
    expect(t6.coreAnswer).toContain('불허');

    // 7. 학점포기는 어때?
    const t7 = await engine.processTurn({ conversationId: cid, query: '학점포기는 어때?', scope: 'undergraduate' }, delegateRetrieve);
    expect(t7.primaryArticle?.id).toBe('DKU-2-1-2-ARTICLE-7-3');

    // 8. 두 제도의 차이를 알려줘. (contextual comparison using previousTopic=retake + activeTopic=credit_waiver)
    const t8 = await engine.processTurn({ conversationId: cid, query: '두 제도의 차이를 알려줘.', scope: 'undergraduate' }, delegateRetrieve);
    expect(t8.conversationMeta?.policyAction).toBe('COMPARE_SYSTEMS');
    expect(t8.conversationMeta?.comparisonTable?.title).toContain('재수강');
    expect(t8.conversationMeta?.comparisonTable?.title).toContain('학점포기');

    // 9. 신청은 언제 해야 해?
    const t9 = await engine.processTurn({ conversationId: cid, query: '신청은 언제 해야 해?', scope: 'undergraduate' }, delegateRetrieve);
    expect(t9.isGrounded).toBe(true);

    // 10. 그 근거가 어디에 나와?
    const t10 = await engine.processTurn({ conversationId: cid, query: '그 근거가 어디에 나와?', scope: 'undergraduate' }, delegateRetrieve);
    expect(t10.conversationMeta?.policyAction).toBe('SHOW_SOURCE');
    expect(t10.primaryArticle).not.toBeNull();

    // 11. 고마워.
    const t11 = await engine.processTurn({ conversationId: cid, query: '고마워.', scope: 'undergraduate' }, delegateRetrieve);
    expect(t11.conversationMeta?.policyAction).toBe('THANK');

    // 12. 나 막학기인데 성적을 좀 올리고 싶어. 어떻게 하는 게 좋을까?
    const t12 = await engine.processTurn(
      { conversationId: cid, query: '나 막학기인데 성적을 좀 올리고 싶어. 어떻게 하는 게 좋을까?', scope: 'undergraduate' },
      delegateRetrieve
    );
    expect(t12.primaryArticle?.id).toBe('DKU-2-1-2-ARTICLE-7');
    expect(t12.secondaryArticles.some((a) => a.id === 'DKU-2-1-2-ARTICLE-7-3')).toBe(true);
  });
});

describe('Phase 5.6: AnswerStyleValidator & 1-Shot Retry', () => {
  const art7 = articleMap.get('DKU-2-1-2-ARTICLE-7')!;

  it('catches FACT-1 leak, meta role leak, regulation name confusion, and excessive length', () => {
    const res = validateAnswerStyle({
      output: {
        naturalExplanation:
          '저는 단국대학교 학생을 돕는 AI 어시스턴트입니다. FACT-1 근거와 학칙 제7조에 따라 C+ 이하는 재수강이 가능합니다.',
        referencedFactIds: ['FACT-1'],
        cautionNote: null,
        followUpSuggestions: [],
      },
      selectedArticles: [art7],
      maxChars: 50,
    });
    expect(res.passed).toBe(false);
    const rules = new Set(res.violations.map((v) => v.rule));
    expect(rules.has('INTERNAL_ID_LEAK')).toBe(true);
    expect(rules.has('META_ROLE_LEAK')).toBe(true);
    expect(rules.has('REGULATION_NAME_CONFUSION')).toBe(true);
    expect(rules.has('EXCESSIVE_LENGTH')).toBe(true);
  });

  it('retries once when first LLM attempt leaks FACT-1 and succeeds on clean second attempt', async () => {
    const phase4 = await delegateRetrieve('C+ 과목도 재수강할 수 있는지 자세히 설명해줘', 'undergraduate');
    let calls = 0;

    const result = await enhanceAnswerWithLocalLLM({
      query: 'C+ 과목도 재수강할 수 있는지 자세히 설명해줘',
      mode: 'local-ai',
      llmStatus: 'ready',
      modelId: 'Qwen3.5-0.8B-q4f16_1-MLC',
      phase4Answer: phase4,
      allArticleIds,
      recentUserQueries: ['C+ 과목도 재수강할 수 있나요?'],
      generate: async () => {
        calls++;
        if (calls === 1) {
          return {
            text: JSON.stringify({
              naturalExplanation: 'FACT-1에 따르면 C+ 이하는 재수강할 수 있습니다.',
              referencedFactIds: ['FACT-1'],
              cautionNote: '학사학위취득유예자는 불가합니다.',
              followUpSuggestions: [],
            }),
            latencyMs: 200,
          };
        }
        return {
          text: JSON.stringify({
            naturalExplanation:
              '네, 가능해요. 학칙 시행세칙 제7조에 따라 취득 성적이 C+ 이하인 과목은 한 학기 최대 6학점 이내에서 재수강할 수 있어요.',
            referencedFactIds: ['FACT-1'],
            cautionNote: '다만 학사학위취득유예자는 재수강이 불가해요.',
            followUpSuggestions: ['재수강하면 최대 몇 등급까지 받을 수 있나요?'],
          }),
          latencyMs: 220,
        };
      },
    });

    expect(calls).toBe(2);
    expect(result.localLLMMeta?.usedLocalLLM).toBe(true);
    expect(result.localLLMMeta?.naturalExplanation).not.toContain('FACT-1');
    expect(result.localLLMMeta?.naturalExplanation).toContain('학칙 시행세칙 제7조');
  });
});
