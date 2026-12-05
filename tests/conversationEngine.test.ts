import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConversationEngine } from '../src/services/conversation/conversationEngine';
import { fuseHybridResults } from '../src/services/hybridSearch';
import { LexicalSearchEngine } from '../src/services/lexicalSearch';
import { LifeSearchEngine } from '../src/services/lifeSearch';
import { buildStructuredResponse } from '../src/services/responseBuilder';
import { rerankCandidates } from '../src/services/retrieval/reranker';
import type { LifeItem } from '../src/types/life';
import type { Article, AudienceScope, TableRecord } from '../src/types/regulation';

interface ScenarioTurn {
  query: string;
  expected_topic?: string;
  expected_policy?: string;
  expected_article_ids?: string[];
  expect_rewritten?: boolean;
  expect_topic_switch?: boolean;
  expect_life_hit?: boolean;
}

interface Scenario {
  id: string;
  category: string;
  scope: AudienceScope;
  turns: ScenarioTurn[];
}

const ROOT = path.resolve(__dirname, '..');
const KB_DIR = path.join(ROOT, 'public', 'knowledge');
const SCENARIOS_PATH = path.join(ROOT, 'data', 'evaluation', 'multi_turn_scenarios.json');
const REPORT_PATH = path.join(ROOT, 'data', 'reports', 'conversation_evaluation_report.json');

const articles: Article[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'articles.json'), 'utf-8'));
const tables: TableRecord[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'tables.json'), 'utf-8'));
const lifeItems: LifeItem[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'life_items.json'), 'utf-8'));
const scenarios: Scenario[] = JSON.parse(fs.readFileSync(SCENARIOS_PATH, 'utf-8'));

const articleMap = new Map(articles.map((a) => [a.id, a]));
const tableMap = new Map(tables.map((t) => [t.id, t]));
const lexicalEngine = new LexicalSearchEngine(articles);
const lifeEngine = new LifeSearchEngine(lifeItems);

async function delegateRetrieve(query: string, scope: AudienceScope) {
  const t0 = performance.now();
  const lexHits = lexicalEngine.search(query, scope, 20);
  const fused = fuseHybridResults(lexHits, [], { topK: 8 });
  const ans = buildStructuredResponse({
    query,
    scope,
    mode: 'lexical-only',
    hits: fused,
    latencyMs: Math.max(1, Math.round(performance.now() - t0)),
    articleMap,
    tableMap,
  });
  ans.lifeItems = lifeEngine.search(query, null, { topK: 4 });
  return ans;
}

describe('Phase 4 Multi-Turn Conversation Engine (30 scenarios)', () => {
  it('evaluates all 30 multi-turn scenarios and writes unmodified metrics report', async () => {
    const engine = new ConversationEngine(articleMap);

    let totalTurns = 0;
    let topicChecked = 0;
    let topicCorrect = 0;
    let policyChecked = 0;
    let policyCorrect = 0;
    let retrievalChecked = 0;
    let retrievalTop1Correct = 0;
    let retrievalTop3Correct = 0;
    let rewriteChecked = 0;
    let rewriteCorrect = 0;
    let topicSwitchChecked = 0;
    let topicSwitchContamination = 0;
    let oosChecked = 0;
    let oosRefused = 0;
    let scenariosFullyPassed = 0;
    const latencies: number[] = [];
    const misses: Array<{ scenario: string; turn: number; query: string; reason: string }> = [];

    for (const sc of scenarios) {
      const convId = `eval-${sc.id}`;
      let scenarioOk = true;

      for (let i = 0; i < sc.turns.length; i++) {
        const turn = sc.turns[i];
        totalTurns++;
        const ans = await engine.processTurn(
          { conversationId: convId, query: turn.query, scope: sc.scope },
          delegateRetrieve
        );
        latencies.push(ans.latencyMs);
        const meta = ans.conversationMeta!;

        if (turn.expected_topic) {
          topicChecked++;
          if (meta.topic === turn.expected_topic) topicCorrect++;
          else {
            scenarioOk = false;
            misses.push({
              scenario: sc.id,
              turn: i + 1,
              query: turn.query,
              reason: `topic expected=${turn.expected_topic}, got=${meta.topic}`,
            });
          }
        }

        if (turn.expected_policy) {
          policyChecked++;
          if (meta.policyAction === turn.expected_policy) policyCorrect++;
          else {
            scenarioOk = false;
            misses.push({
              scenario: sc.id,
              turn: i + 1,
              query: turn.query,
              reason: `policy expected=${turn.expected_policy}, got=${meta.policyAction}`,
            });
          }
          if (turn.expected_policy === 'OUT_OF_SCOPE') {
            oosChecked++;
            if (!ans.isGrounded) oosRefused++;
          }
        }

        if (turn.expected_article_ids && turn.expected_article_ids.length > 0) {
          retrievalChecked++;
          const hitIds = ans.hits.map((h) => h.articleId);
          const displayedIds = [
            ans.primaryArticle?.id,
            ...ans.secondaryArticles.map((a) => a.id),
          ].filter(Boolean) as string[];
          const topIds = Array.from(new Set([...displayedIds, ...hitIds]));
          if (topIds[0] && turn.expected_article_ids.includes(topIds[0])) {
            retrievalTop1Correct++;
            retrievalTop3Correct++;
          } else if (topIds.slice(0, 3).some((id) => turn.expected_article_ids!.includes(id))) {
            retrievalTop3Correct++;
            scenarioOk = false;
            misses.push({
              scenario: sc.id,
              turn: i + 1,
              query: turn.query,
              reason: `article top1 expected=${turn.expected_article_ids.join('|')}, got=${topIds[0]} (rewritten="${meta.rewrittenQuery}")`,
            });
          } else {
            scenarioOk = false;
            misses.push({
              scenario: sc.id,
              turn: i + 1,
              query: turn.query,
              reason: `article miss expected=${turn.expected_article_ids.join('|')}, got=${topIds.slice(0, 3).join(',')} (rewritten="${meta.rewrittenQuery}")`,
            });
          }
        }

        if (turn.expect_rewritten) {
          rewriteChecked++;
          if (meta.wasRewritten) rewriteCorrect++;
          else {
            scenarioOk = false;
            misses.push({
              scenario: sc.id,
              turn: i + 1,
              query: turn.query,
              reason: `expected contextual rewrite, got original="${meta.rewrittenQuery}"`,
            });
          }
        }

        if (turn.expect_topic_switch) {
          topicSwitchChecked++;
          if (!meta.topicSwitched || meta.wasRewritten) {
            topicSwitchContamination++;
            scenarioOk = false;
            misses.push({
              scenario: sc.id,
              turn: i + 1,
              query: turn.query,
              reason: `expected clean topic switch, topicSwitched=${meta.topicSwitched}, wasRewritten=${meta.wasRewritten}`,
            });
          }
        }

        if (turn.expect_life_hit) {
          if (!ans.lifeItems || ans.lifeItems.length === 0) {
            scenarioOk = false;
            misses.push({
              scenario: sc.id,
              turn: i + 1,
              query: turn.query,
              reason: 'expected life item hit, got 0',
            });
          }
        }
      }

      if (scenarioOk) scenariosFullyPassed++;
    }

    const report = {
      evaluated_at: new Date().toISOString(),
      scenario_count: scenarios.length,
      total_turns: totalTurns,
      metrics: {
        topic_tracking_accuracy: Number(((topicCorrect / Math.max(1, topicChecked)) * 100).toFixed(2)),
        policy_intent_accuracy: Number(((policyCorrect / Math.max(1, policyChecked)) * 100).toFixed(2)),
        contextual_retrieval_top1_accuracy: Number(((retrievalTop1Correct / Math.max(1, retrievalChecked)) * 100).toFixed(2)),
        contextual_retrieval_top3_accuracy: Number(((retrievalTop3Correct / Math.max(1, retrievalChecked)) * 100).toFixed(2)),
        contextual_rewrite_rate: Number(((rewriteCorrect / Math.max(1, rewriteChecked)) * 100).toFixed(2)),
        context_contamination_rate: Number(((topicSwitchContamination / Math.max(1, topicSwitchChecked)) * 100).toFixed(2)),
        out_of_scope_refusal_accuracy: Number(((oosRefused / Math.max(1, oosChecked)) * 100).toFixed(2)),
        multi_turn_scenario_success_rate: Number(((scenariosFullyPassed / scenarios.length) * 100).toFixed(2)),
        mean_latency_ms: Number((latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(2)),
      },
      misses,
    };

    fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf-8');

    expect(scenarios.length).toBeGreaterThanOrEqual(30);
    expect(report.metrics.topic_tracking_accuracy).toBeGreaterThanOrEqual(90);
    expect(report.metrics.policy_intent_accuracy).toBeGreaterThanOrEqual(90);
    expect(report.metrics.contextual_retrieval_top1_accuracy).toBeGreaterThanOrEqual(85);
    expect(report.metrics.contextual_retrieval_top3_accuracy).toBeGreaterThanOrEqual(95);
    expect(report.metrics.context_contamination_rate).toBeLessThanOrEqual(10);
    expect(report.metrics.out_of_scope_refusal_accuracy).toBe(100);
  });

  it('strictly isolates context between different conversation sessions and resets cleanly on new chat', async () => {
    const engine = new ConversationEngine(articleMap);

    // Session A discusses retake
    await engine.processTurn(
      { conversationId: 'session-A', query: 'C+ 과목 재수강 조건 알려줘', scope: 'undergraduate' },
      delegateRetrieve
    );
    // Session B discusses graduate leave
    await engine.processTurn(
      { conversationId: 'session-B', query: '대학원 휴학 조건 알려줘', scope: 'graduate' },
      delegateRetrieve
    );

    // Follow-up in Session A must still be retake (NOT graduate leave!)
    const followA = await engine.processTurn(
      { conversationId: 'session-A', query: '그럼 몇 학점까지?', scope: 'undergraduate' },
      delegateRetrieve
    );
    expect(followA.conversationMeta?.topic).toBe('retake');
    expect(followA.primaryArticle?.id).toBe('DKU-2-1-2-ARTICLE-7');

    // Follow-up in Session B must still be graduate leave
    const followB = await engine.processTurn(
      { conversationId: 'session-B', query: '박사는?', scope: 'graduate' },
      delegateRetrieve
    );
    expect(followB.conversationMeta?.topic).toBe('leave_of_absence');
    expect(followB.primaryArticle?.id).toBe('DKU-2-1-3-ARTICLE-17');

    // Resetting Session A wipes its memory cleanly
    engine.resetConversation('session-A');
    const freshA = engine.getState('session-A');
    expect(freshA?.activeTopic).toBeNull();
    expect(freshA?.turnCount).toBe(0);
  });

  it('switches cleanly from graduation to colloquial excused absence without context contamination', async () => {
    const engine = new ConversationEngine(articleMap);

    // Turn 1: Graduation requirements
    const t1 = await engine.processTurn(
      { conversationId: 'colloquial-shift', query: '학부 졸업요건 알려줘', scope: 'undergraduate' },
      delegateRetrieve
    );
    expect(t1.conversationMeta?.topic).toBe('graduation');

    // Turn 2: Colloquial illness absence with receipt (must NOT inherit graduation!)
    const t2 = await engine.processTurn(
      {
        conversationId: 'colloquial-shift',
        query: '어제 아파서 빠졌는데 영수증만 있어. 어디서 언제까지 신청해?',
        scope: 'undergraduate',
      },
      delegateRetrieve
    );
    expect(t2.conversationMeta?.topic).toBe('excused_absence');
    expect(t2.conversationMeta?.wasRewritten).toBe(false);
    expect(t2.primaryArticle?.id).toBe('DKU-2-1-2-ARTICLE-12-2');
  });

  it('accurately ranks Art.33 (시험자격·평가) #1 for attendance F-grade query and key welcome prompts', async () => {
    const engine = new ConversationEngine(articleMap);

    const cases: Array<{ query: string; scope: 'undergraduate' | 'graduate'; expectedId: string }> = [
      { query: '몇 번 결석하면 F를 받나요?', scope: 'undergraduate', expectedId: 'DKU-2-1-1-ARTICLE-33' },
      { query: '아파서 결석했는데 공결은 며칠 안에 신청해야 하나요?', scope: 'undergraduate', expectedId: 'DKU-2-1-2-ARTICLE-12-2' },
      { query: '한 학기에 최대 몇 학점까지 수강할 수 있나요?', scope: 'undergraduate', expectedId: 'DKU-2-1-2-ARTICLE-4' },
      { query: 'C+ 과목도 재수강할 수 있나요?', scope: 'undergraduate', expectedId: 'DKU-2-1-2-ARTICLE-7' },
      { query: '졸업을 미루려면 어떻게 해야 하나요?', scope: 'undergraduate', expectedId: 'DKU-2-1-2-ARTICLE-53-2' },
      { query: '대학원생은 몇 학기까지 휴학할 수 있나요?', scope: 'graduate', expectedId: 'DKU-2-1-3-ARTICLE-17' },
    ];

    async function delegateRetrieveWithRerank(query: string, scope: AudienceScope) {
      const t0 = performance.now();
      const lexHits = lexicalEngine.search(query, scope, 20);
      const fused = fuseHybridResults(lexHits, [], { topK: 15 });
      const reranked = rerankCandidates(fused, articleMap, { query, scope, topK: 8 });
      const ans = buildStructuredResponse({
        query,
        scope,
        mode: 'hybrid',
        hits: reranked,
        latencyMs: Math.max(1, Math.round(performance.now() - t0)),
        articleMap,
        tableMap,
      });
      ans.lifeItems = lifeEngine.search(query, null, { topK: 4 });
      return ans;
    }

    for (let i = 0; i < cases.length; i++) {
      const c = cases[i];
      const res = await engine.processTurn(
        { conversationId: `welcome-check-${i}`, query: c.query, scope: c.scope },
        delegateRetrieveWithRerank
      );
      expect(res.primaryArticle?.id).toBe(c.expectedId);
    }
  });
});
