import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ConversationEngine } from '../src/services/conversation/conversationEngine';
import { fuseHybridResults } from '../src/services/hybridSearch';
import { LexicalSearchEngine } from '../src/services/lexicalSearch';
import { LifeSearchEngine } from '../src/services/lifeSearch';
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

function createRetrieveSpy() {
  const calls: string[] = [];
  const fn = async (query: string, scope: AudienceScope) => {
    calls.push(query);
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
  };
  return { fn, calls };
}

describe('Conversational RAG 2.1 Integration Audit (P0-1 through P0-6 & 10 Regression Cases)', () => {
  it('passes all 10 public regression questions cleanly in fast mode', async () => {
    const engine = new ConversationEngine(articleMap, tableMap, lifeItems);
    const { fn: retrieve } = createRetrieveSpy();

    // 1. 학부생 졸업요건이랑 수료 신청 기한 알려줘
    const q1 = await engine.processTurn(
      { conversationId: 'reg-1', query: '학부생 졸업요건이랑 수료 신청 기한 알려줘', scope: 'undergraduate' },
      retrieve
    );
    expect(q1.primaryArticle?.id).toBe('DKU-2-1-1-ARTICLE-47');
    expect(q1.coreAnswer).toMatch(/130학점/);
    expect(q1.coreAnswer).toMatch(/미확인 항목\(수료 신청 기한\)/);
    expect(q1.coreAnswer).not.toMatch(/학사학위취득 유예는 1회/);

    // 2. 직후 “어제 아파서 빠졌는데 영수증만 있어. 어디서 언제까지 신청해?”
    const q2 = await engine.processTurn(
      {
        conversationId: 'reg-1',
        query: '어제 아파서 빠졌는데 영수증만 있어. 어디서 언제까지 신청해?',
        scope: 'undergraduate',
      },
      retrieve
    );
    expect(q2.primaryArticle?.id).toBe('DKU-2-1-2-ARTICLE-12-2');
    expect(q2.coreAnswer).not.toMatch(/졸업요건|130학점/);
    expect(q2.coreAnswer).toMatch(/진료비 영수증만으로는.*어렵/);
    expect(q2.coreAnswer).toMatch(/진단서/);
    expect(q2.coreAnswer).toMatch(/웹정보시스템/);
    expect(q2.coreAnswer).toMatch(/질병 인정기간은 2주 이내/);
    expect(q2.coreAnswer).toMatch(/14일 이내/);

    // 3. “그럼 어디서 신청해?”
    const q3 = await engine.processTurn(
      { conversationId: 'reg-1', query: '그럼 어디서 신청해?', scope: 'undergraduate' },
      retrieve
    );
    expect(q3.conversationMeta?.topic).toBe('excused_absence');
    expect(q3.coreAnswer).toMatch(/^유고결석\(공결\)은 단국대 웹정보시스템/);

    // 4. “재수강하면 A+ 받을 수 있어? 그럼 C+ 과목도 재수강 돼?”
    const q4 = await engine.processTurn(
      {
        conversationId: 'reg-4',
        query: '재수강하면 A+ 받을 수 있어? 그럼 C+ 과목도 재수강 돼?',
        scope: 'undergraduate',
      },
      retrieve
    );
    expect(q4.primaryArticle?.id).toBe('DKU-2-1-2-ARTICLE-7');
    expect(q4.coreAnswer).toMatch(/A\+.*아니요|아니요.*A\+/);
    expect(q4.coreAnswer).toMatch(/일반 수강과 달리/);
    expect(q4.coreAnswer).toMatch(/C\+.*네,|네,.*C\+ 이하/);
    expect(q4.lifeItems ?? []).toHaveLength(0);

    // 5~6. “학교에서 엑셀 무료로 쓸 수 있어?” -> “휴학생도 사용할 수 있나?”
    const q5 = await engine.processTurn(
      { conversationId: 'reg-5', query: '학교에서 엑셀 무료로 쓸 수 있어?', scope: 'undergraduate' },
      retrieve
    );
    expect(q5.primaryArticle).toBeNull();
    expect(q5.coreAnswer).toMatch(/Microsoft 365/);
    expect((q5.lifeItems ?? []).map((l) => l.item.id)).toEqual(['DKU-LIFE-BENEFIT-MS365']);

    const q6 = await engine.processTurn(
      { conversationId: 'reg-5', query: '휴학생도 사용할 수 있나?', scope: 'undergraduate' },
      retrieve
    );
    expect(q6.conversationMeta?.topic).toBe('student_benefit');
    expect(q6.coreAnswer).toMatch(/네, 휴학생도 Microsoft 365/);
    expect((q6.lifeItems ?? []).map((l) => l.item.id)).toEqual(['DKU-LIFE-BENEFIT-MS365']);

    // 7. “죽전캠에서 노트북 빌리려면 어디 가야 돼?”
    const q7 = await engine.processTurn(
      { conversationId: 'reg-7', query: '죽전캠에서 노트북 빌리려면 어디 가야 돼?', scope: 'undergraduate' },
      retrieve
    );
    expect(q7.isGrounded).toBe(false);
    expect(q7.coreAnswer).toMatch(/직접 근거를 확인하지 못했습니다/);
    expect(q7.coreAnswer).not.toMatch(/MATLAB|무료로 이용할 수/);
    expect(q7.lifeItems ?? []).toHaveLength(0);

    // 8. “영어교과 면제받으면 부족한 졸업학점도 채워져?”
    const q8 = await engine.processTurn(
      {
        conversationId: 'reg-8',
        query: '영어교과 면제받으면 부족한 졸업학점도 채워져?',
        scope: 'undergraduate',
      },
      retrieve
    );
    expect(q8.coreAnswer).toMatch(/^아니요,.*취득학점이 부여되지 않/);
    expect(q8.additionalNotes.join(' ')).not.toMatch(/MY 단잇에 등록/);

    // 9. 90학점 3.5 + 남은 30학점으로 3.8?
    const q9 = await engine.processTurn(
      {
        conversationId: 'reg-9',
        query: '지금까지 90학점에 평점 3.5인데 남은 30학점으로 3.8 만들 수 있어?',
        scope: 'undergraduate',
      },
      retrieve
    );
    expect(q9.coreAnswer).toMatch(/4\.70/);
    expect(q9.coreAnswer).toMatch(/4\.5 초과|달성이 어렵/);

    // 10. 단독 “어디서 언제까지 신청해?”
    const q10 = await engine.processTurn(
      { conversationId: 'reg-10', query: '어디서 언제까지 신청해?', scope: 'undergraduate' },
      retrieve
    );
    expect(q10.conversationMeta?.policyAction).toBe('CLARIFY_SLOT');
    expect(q10.primaryArticle).toBeNull();
  });

  it('P0-1 & P0-6: runs pre-retrieval LLM query understanding ONCE, passes validated rewrite to retrieve(), and actually changes retrieval path', async () => {
    const engine = new ConversationEngine(articleMap, tableMap, lifeItems);
    const { fn: retrieve, calls: retrieveCalls } = createRetrieveSpy();

    let quCalls = 0;
    let genCalls = 0;
    let capturedGenPrompt = '';
    const executionOrder: string[] = [];

    const spyRetrieve = async (query: string, scope: AudienceScope) => {
      executionOrder.push(`retrieve:${query}`);
      return retrieve(query, scope);
    };

    const res = await runConversationalTurnWithLLM({
      engine,
      retrieve: spyRetrieve,
      conversationId: 'p01-pre-retrieval',
      query: '어제 아파서 빠졌는데 영수증만 있어. 어디서 언제까지 신청해?',
      scope: 'undergraduate',
      mode: 'advanced-ai',
      llmStatus: 'ready',
      modelId: 'mock-2b',
      allArticleIds,
      generate: async ({ systemPrompt, userPrompt }) => {
        if (systemPrompt.includes('질문 분석기')) {
          quCalls++;
          executionOrder.push('llm_query_understanding');
          return {
            text: JSON.stringify({
              intent: 'deadline',
              topics: ['excused_absence'],
              rewrittenQueries: ['질병 유고결석 영수증만 공결 증빙서류 웹정보시스템 신청 경로 14일 기한'],
              entities: {},
              missingSlots: [],
              needsClarification: false,
              clarificationQuestion: null,
            }),
            latencyMs: 4,
          };
        }
        genCalls++;
        executionOrder.push('llm_grounded_generation');
        capturedGenPrompt = userPrompt;
        return {
          text: JSON.stringify({
            naturalExplanation:
              '아니요, 진료비 영수증만으로는 질병 유고결석(공결) 인정이 어렵습니다. 학칙 시행세칙 제12조의2에 따라 진단서(또는 진료확인서·입원확인서)와 진료비 영수증을 함께 준비해 웹정보시스템에서 사유종료일로부터 14일 이내에 신청해야 해요.',
            referencedFactIds: ['FACT-1'],
            cautionNote: '신청 기한이 지나면 출석인정 사유의 효력이 상실됩니다.',
            followUpSuggestions: ['예비군 훈련 공결 서류는 무엇인가요?'],
          }),
          latencyMs: 9,
        };
      },
    });

    // 1. Query understanding ran BEFORE retrieve() and strictly ONCE
    expect(quCalls).toBe(1);
    expect(genCalls).toBe(1);
    expect(executionOrder[0]).toBe('llm_query_understanding');
    expect(executionOrder[1]).toContain('retrieve:질병 유고결석 영수증만');
    expect(retrieveCalls.some((q) => q.includes('질병 유고결석 영수증만'))).toBe(true);

    // 2. P0-2: Table row (질병 및 상해 치료 / 진단서 / 영수증) and official life item (웹정보시스템) are in the actual prompt!
    expect(capturedGenPrompt).toContain('[공식 근거 문헌]');
    expect(capturedGenPrompt).toContain('[사용자 조건 및 결정론적 계산');
    expect(capturedGenPrompt).toMatch(/공식 규정 표 행/);
    expect(capturedGenPrompt).toMatch(/진료비 영수증/);
    expect(capturedGenPrompt).toMatch(/공식 학교생활·혜택 안내/);
    expect(capturedGenPrompt).toMatch(/웹정보시스템/);

    expect(res.localLLMMeta?.usedLLMQueryUnderstanding).toBe(true);
    expect(res.localLLMMeta?.usedLocalLLM).toBe(true);
    expect(res.localLLMMeta?.naturalExplanation).toContain('진단서');
  });

  it('P0-1 & P0-6: rejects LLM query understanding that drops negation/constraints and falls back cleanly with recorded reason', async () => {
    const engine = new ConversationEngine(articleMap, tableMap, lifeItems);
    const { fn: retrieve, calls: retrieveCalls } = createRetrieveSpy();

    const res = await runConversationalTurnWithLLM({
      engine,
      retrieve,
      conversationId: 'p01-reject-bad-qu',
      query: '영수증만 있는데 공결 가능해?',
      scope: 'undergraduate',
      mode: 'advanced-ai',
      llmStatus: 'ready',
      modelId: 'mock-2b',
      allArticleIds,
      generate: async ({ systemPrompt }) => {
        if (systemPrompt.includes('질문 분석기')) {
          // Malicious/bad LLM rewrite that DROPS "영수증만" restriction!
          return {
            text: JSON.stringify({
              intent: 'explanation',
              topics: ['excused_absence'],
              rewrittenQueries: ['유고결석 출석인정 일반 안내'],
              entities: {},
              missingSlots: [],
              needsClarification: false,
              clarificationQuestion: null,
            }),
            latencyMs: 3,
          };
        }
        return {
          text: JSON.stringify({
            naturalExplanation:
              '아니요, 진료비 영수증만으로는 질병 유고결석 인정이 어렵고 학칙 시행세칙 제12조의2에 따라 진단서(또는 진료확인서·입원확인서)와 함께 제출해야 해요.',
            referencedFactIds: ['FACT-1'],
            cautionNote: '사유종료일로부터 14일 이내 신청해야 합니다.',
            followUpSuggestions: [],
          }),
          latencyMs: 8,
        };
      },
    });

    // Bad rewrite must NOT have been sent to retrieve()
    expect(retrieveCalls.some((q) => q === '유고결석 출석인정 일반 안내')).toBe(false);
    expect(res.conversationMeta?.understanding?.source).toBe('rule');
    expect(res.conversationMeta?.understanding?.llmFallbackReason).toMatch(/부정·제한 조건/);
    expect(res.localLLMMeta?.usedLLMQueryUnderstanding).toBe(false);
  });

  it('P0-2 & P0-3: routes article-less official life evidence (MS 365) through hybridRouter & contextBuilder, while blocking unsupported laptop rental', async () => {
    const engine = new ConversationEngine(articleMap, tableMap, lifeItems);
    const { fn: retrieve } = createRetrieveSpy();

    let capturedLifePrompt = '';
    const ms365Res = await runConversationalTurnWithLLM({
      engine,
      retrieve,
      conversationId: 'p03-articleless-life',
      query: '학교에서 엑셀 무료로 쓸 수 있어?',
      scope: 'undergraduate',
      mode: 'advanced-ai',
      llmStatus: 'ready',
      modelId: 'mock-2b',
      allArticleIds,
      generate: async ({ systemPrompt, userPrompt }) => {
        if (systemPrompt.includes('질문 분석기')) {
          return {
            text: JSON.stringify({
              intent: 'cost',
              topics: ['student_benefit'],
              rewrittenQueries: ['Microsoft 365 엑셀 무료 지원'],
              entities: {},
              missingSlots: [],
              needsClarification: false,
              clarificationQuestion: null,
            }),
            latencyMs: 3,
          };
        }
        capturedLifePrompt = userPrompt;
        return {
          text: JSON.stringify({
            naturalExplanation:
              '네, 단국대학교 재학생(휴학생·졸업유예생 포함)은 Microsoft 365 정품 오피스(Word·Excel·PowerPoint)를 재학 기간 동안 무료로 사용할 수 있어요.',
            referencedFactIds: ['FACT-1'],
            cautionNote: '졸업생·수료생·제적생은 이용이 제한됩니다.',
            followUpSuggestions: ['휴학생도 사용할 수 있나요?'],
          }),
          latencyMs: 7,
        };
      },
    });

    expect(ms365Res.primaryArticle).toBeNull();
    expect(capturedLifePrompt).toContain('공식 학교생활·혜택 안내');
    expect(capturedLifePrompt).toContain('https://it4u.dankook.ac.kr/info-1');
    expect(ms365Res.localLLMMeta?.usedLocalLLM).toBe(true);

    // Unsupported query must NOT route to Local LLM even in advanced-ai
    const unsupportedAns = await engine.processTurn(
      { conversationId: 'p03-unsupported', query: '죽전캠에서 노트북 빌리려면 어디 가야 돼?', scope: 'undergraduate' },
      retrieve
    );
    const route = decideHybridRoute({
      mode: 'advanced-ai',
      llmStatus: 'ready',
      query: unsupportedAns.query,
      phase4Answer: unsupportedAns,
    });
    expect(route.useLocalLLM).toBe(false);
    expect(route.reason).toMatch(/불충분|근거 부족/);
  });

  it('handles unseen colloquial, negation, multi-condition, and insufficient-evidence queries cleanly', async () => {
    const engine = new ConversationEngine(articleMap, tableMap, lifeItems);
    const { fn: retrieve } = createRetrieveSpy();

    // Unseen equipment rental (천안캠 아이패드 대여) -> must NOT fabricate or substitute MATLAB
    const u1 = await engine.processTurn(
      { conversationId: 'unseen-1', query: '천안캠에서 아이패드 대여할 수 있는 곳 있어?', scope: 'undergraduate' },
      retrieve
    );
    expect(u1.isGrounded).toBe(false);
    expect(u1.coreAnswer).not.toMatch(/MATLAB/);

    // Unseen topic switch from graduation deferral -> illness receipt-only
    await engine.processTurn(
      { conversationId: 'unseen-2', query: '졸업유예 최대 몇 학기까지 돼?', scope: 'undergraduate' },
      retrieve
    );
    const u2 = await engine.processTurn(
      { conversationId: 'unseen-2', query: '병원 영수증만 가지고 있는데 병결 신청 가능해?', scope: 'undergraduate' },
      retrieve
    );
    expect(u2.primaryArticle?.id).toBe('DKU-2-1-2-ARTICLE-12-2');
    expect(u2.coreAnswer).toMatch(/아니요|어렵/);
    expect(u2.coreAnswer).not.toMatch(/유예/);

    // Post-deadline (2026-12-12) English exemption credit-impact policy STILL answers accurately
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T10:00:00+09:00'));
    try {
      const postDeadline = await engine.processTurn(
        {
          conversationId: 'post-deadline-policy',
          query: '영어교과 면제받으면 부족한 졸업학점도 채워져?',
          scope: 'undergraduate',
        },
        retrieve
      );
      expect(postDeadline.isGrounded).toBe(true);
      expect(postDeadline.coreAnswer).toMatch(/^아니요,.*취득학점이 부여되지 않/);
    } finally {
      vi.useRealTimers();
    }

    // Natural colloquial persistent conditions ("의대인데...", "졸업유예 상태인데...")
    const colEngine = new ConversationEngine(articleMap, tableMap, lifeItems);
    await colEngine.processTurn(
      { conversationId: 'col-dept', query: '의대인데 학점포기 돼?', scope: 'undergraduate' },
      retrieve
    );
    const colFollow = await colEngine.processTurn(
      { conversationId: 'col-dept', query: '그럼 학점포기 신청 가능해?', scope: 'undergraduate' },
      retrieve
    );
    expect(colFollow.coreAnswer).toMatch(/의과|의대/);
  });
});
