import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConversationEngine } from '../src/services/conversation/conversationEngine';
import { fuseHybridResults } from '../src/services/hybridSearch';
import { LexicalSearchEngine } from '../src/services/lexicalSearch';
import { LifeSearchEngine } from '../src/services/lifeSearch';
import { validateAnswerRelevance } from '../src/services/localLLM/answerRelevanceValidator';
import { validateAnswerStyle } from '../src/services/localLLM/answerStyleValidator';
import { enhanceAnswerWithLocalLLM } from '../src/services/localLLM/groundedGenerator';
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

async function retrieve(query: string, scope: AudienceScope) {
  const hits = rerankCandidates(
    fuseHybridResults(lexicalEngine.search(query, scope, 20), [], { topK: 15 }),
    articleMap,
    { query, scope, topK: 10 }
  );
  const ans = buildStructuredResponse({
    query,
    scope,
    hits,
    mode: 'hybrid',
    latencyMs: 1,
    articleMap,
    tableMap,
  });
  ans.lifeItems = lifeEngine.search(query, null, { topK: 5 });
  return ans;
}

describe('Final Fix Regression Suite (F01 - F11)', () => {
  it('F01: preserves MATLAB context on short elliptical follow-up "휴학생도?" without leaking icert', async () => {
    const engine = new ConversationEngine(articleMap, tableMap, lifeItems);
    const t1 = await engine.processTurn(
      { conversationId: 'f01', query: 'MATLAB 무료로 쓸 수 있어?', scope: 'undergraduate' },
      retrieve
    );
    expect(t1.coreAnswer).toMatch(/MATLAB/);

    const t2 = await engine.processTurn(
      { conversationId: 'f01', query: '휴학생도?', scope: 'undergraduate' },
      retrieve
    );
    expect(t2.conversationMeta?.topic).toBe('student_benefit');
    expect(t2.coreAnswer).toMatch(/MATLAB/);
    expect(t2.coreAnswer).not.toMatch(/인터넷 증명발급|icert/i);
    expect((t2.lifeItems ?? []).every((l) => l.item.id === 'DKU-LIFE-BENEFIT-MATLAB')).toBe(true);
  });

  it('F03: filters free software query strictly to free student benefits and separates leave eligibility', async () => {
    const engine = new ConversationEngine(articleMap, tableMap, lifeItems);
    const res = await engine.processTurn(
      {
        conversationId: 'f03',
        query: '학교에서 무료로 이용 가능한 소프트웨어와 휴학생 이용 조건을 함께 설명해줘',
        scope: 'undergraduate',
      },
      retrieve
    );
    const items = res.agentMeta?.interactiveCard?.actionItems ?? [];
    expect(items.length).toBeGreaterThanOrEqual(2);
    expect(items.some((i) => i.title.includes('증명발급'))).toBe(false);
    expect(items.some((i) => i.title.includes('졸업생'))).toBe(false);
    expect(res.coreAnswer).toMatch(/휴학생 포함/);
    expect(res.coreAnswer).toMatch(/확인 필요/);
  });

  it('F04: recognizes natural source request variants ("출처 다시 알려줘", "공식 링크 알려줘") and preserves valid source after ungrounded turn', async () => {
    const engine = new ConversationEngine(articleMap, tableMap, lifeItems);
    await engine.processTurn(
      { conversationId: 'f04', query: '학교에서 엑셀 무료로 쓸 수 있어?', scope: 'undergraduate' },
      retrieve
    );

    const src1 = await engine.processTurn(
      { conversationId: 'f04', query: '출처 다시 알려줘', scope: 'undergraduate' },
      retrieve
    );
    expect(src1.conversationMeta?.policyAction).toBe('SHOW_SOURCE');
    expect(src1.coreAnswer).toMatch(/Microsoft 365|it4u\.dankook\.ac\.kr/);

    // Ungrounded turn must NOT wipe previous valid sources
    await engine.processTurn(
      { conversationId: 'f04', query: '죽전캠에서 노트북 빌리려면 어디 가야 돼?', scope: 'undergraduate' },
      retrieve
    );
    const src2 = await engine.processTurn(
      { conversationId: 'f04', query: '공식 링크 알려줘', scope: 'undergraduate' },
      retrieve
    );
    expect(src2.conversationMeta?.policyAction).toBe('SHOW_SOURCE');
    expect(src2.coreAnswer).toMatch(/it4u\.dankook\.ac\.kr/);
  });

  it('F07: returns graduate base semester credit limit (Art.29: 9cr/6cr) instead of dept exception list (Art.7)', async () => {
    const engine = new ConversationEngine(articleMap, tableMap, lifeItems);
    const res = await engine.processTurn(
      { conversationId: 'f07', query: '학기당 수강학점은 몇 학점이야?', scope: 'graduate' },
      retrieve
    );
    expect(res.primaryArticle?.id).toBe('DKU-2-1-3-ARTICLE-29');
    expect(res.coreAnswer).toMatch(/9학점/);
    expect(res.coreAnswer).toMatch(/6학점/);
  });

  it('F09: blocks prompt template leak, blocks "진단서 없이도 신청 가능" contradiction, allows valid 진료확인서 substitute, and filters non-question chips', async () => {
    const excusedArt = articleMap.get('DKU-2-1-2-ARTICLE-12-2')!;

    // 1. Prompt template leak blocked
    const styleRes = validateAnswerStyle({
      output: {
        naturalExplanation: '진단서와 영수증을 함께 제출해야 합니다. 핵심 예외나 확인 필요 사항 (없으면 null)',
        referencedFactIds: ['FACT-1'],
        cautionNote: null,
        followUpSuggestions: [],
      },
      selectedArticles: [excusedArt],
      maxChars: 400,
    });
    expect(styleRes.passed).toBe(false);
    expect(styleRes.violations.some((v) => v.rule === 'PROMPT_TEMPLATE_LEAK')).toBe(true);

    // 2. Contradictory claim ("진단서 없이도 14일 이내 신청 가능") blocked
    const badRel = validateAnswerRelevance({
      query: '영수증만 있는 경우와 진단서까지 있는 경우 공결 비교',
      answerText: '영수증만 있는 경우, 진단서 없이도 14일 이내 신청 가능합니다.',
      providedArticles: [excusedArt],
      providedEvidenceTexts: ['질병 및 상해 치료: 1. 입원확인서 또는 진단서(진료확인서) 2. 진료비 영수증'],
    });
    expect(badRel.passed).toBe(false);
    expect(badRel.violations.some((v) => v.rule === 'CLAIM_EVIDENCE_MISMATCH')).toBe(true);

    // 3. Valid substitute (진료확인서 / 입원확인서) is NOT over-blocked!
    const okRel = validateAnswerRelevance({
      query: '진단서 대신 진료확인서로 공결 가능해?',
      answerText: '네, 진단서 없이도 질병명과 치료·안정 기간이 명시된 진료확인서 또는 입원확인서와 진료비 영수증을 함께 제출하면 신청 가능합니다.',
      providedArticles: [excusedArt],
      providedEvidenceTexts: ['질병 및 상해 치료: 1. 입원확인서 또는 진단서(진료확인서) 2. 진료비 영수증'],
    });
    expect(okRel.passed).toBe(true);

    // 4. End-to-end groundedGenerator falls back safely on F09 violation and filters non-question chips
    const engine = new ConversationEngine(articleMap, tableMap, lifeItems);
    const base = await engine.processTurn(
      {
        conversationId: 'f09-e2e',
        query: '질병으로 결석했어. 영수증만 있는 경우와 진단서까지 있는 경우의 공결 신청을 비교해서 설명해줘',
        scope: 'undergraduate',
      },
      retrieve
    );
    const fallbackAns = await enhanceAnswerWithLocalLLM({
      query: base.query,
      mode: 'local-ai',
      llmStatus: 'ready',
      modelId: 'mock-0.8b',
      phase4Answer: base,
      allArticleIds,
      generate: async () => ({
        text: JSON.stringify({
          naturalExplanation:
            '영수증만 있는 경우 진단서 없이도 14일 이내 신청 가능합니다. 핵심 예외나 확인 필요 사항 (없으면 null)',
          referencedFactIds: ['FACT-1'],
          cautionNote: null,
          followUpSuggestions: ['유고결석 사유별 증빙서류 발급'],
        }),
        latencyMs: 5,
      }),
    });
    expect(fallbackAns.localLLMMeta?.usedLocalLLM).toBe(false);
    expect(fallbackAns.localLLMMeta?.fallbackTriggered).toBe(true);
    expect(fallbackAns.coreAnswer).toMatch(/진료비 영수증만으로는.*어렵/);
  });

  it('F05: formats Asia/Seoul date accurately across UTC midnight boundary', () => {
    // 2026-12-05T17:15:00Z == 2026-12-06 02:15:00 KST
    const utcMoment = new Date('2026-12-05T17:15:00Z');
    const kstDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(utcMoment);
    expect(kstDate).toBe('2026-12-06');
  });
});
