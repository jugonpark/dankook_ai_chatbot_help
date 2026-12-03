import fs from 'node:fs';
import path from 'node:path';
import { prebuiltAppConfig } from '@mlc-ai/web-llm';
import { describe, expect, it } from 'vitest';
import { buildGroundedContext } from '../src/services/localLLM/contextBuilder';
import { validateGroundedOutput } from '../src/services/localLLM/evidenceValidator';
import { enhanceAnswerWithLocalLLM } from '../src/services/localLLM/groundedGenerator';
import { decideHybridRoute } from '../src/services/localLLM/hybridRouter';
import { LOCAL_MODEL_REGISTRY } from '../src/services/localLLM/modelRegistry';
import {
  parseGroundedExplanationOutput,
  parseQueryUnderstandingOutput,
} from '../src/services/localLLM/outputSchemas';
import type { Article, StructuredAnswer } from '../src/types/regulation';

const KB_DIR = path.resolve(__dirname, '../public/knowledge');
const articles: Article[] = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'articles.json'), 'utf-8'));
const articleMap = new Map(articles.map((a) => [a.id, a]));
const allArticleIds = new Set(articles.map((a) => a.id));

const artRetake = articleMap.get('DKU-2-1-2-ARTICLE-7')!;
const artDeleted = articles.find((a) => a.status === 'deleted')!;

function makeSamplePhase4Answer(primary: Article): StructuredAnswer {
  return {
    query: 'C+ 받은 과목인데 졸업유예랑 같이 재수강 가능한지 자세히 설명해줘',
    scope: 'undergraduate',
    mode: 'hybrid',
    confidence: 'high',
    latencyMs: 5,
    isGrounded: true,
    coreAnswer: primary.summary,
    audienceLabel: '학부생 (학칙 시행세칙)',
    needsScopeClarification: false,
    conditions: primary.conditions,
    exceptions: primary.exceptions,
    primaryArticle: primary,
    secondaryArticles: [],
    relatedArticles: [],
    tables: [],
    revisionDate: primary.revision_date,
    effectiveDate: primary.effective_date,
    additionalNotes: [],
    suggestedQuestions: primary.example_questions,
    officialSourceUrl: primary.source_url,
    hits: [{ articleId: primary.id, score: 0.03, lexicalScore: 12, semanticScore: 0.9, exactMatch: false }],
  };
}

describe('Phase 5: WebLLM Model Registry Verification', () => {
  it('verifies every registered model ID exists in @mlc-ai/web-llm prebuiltAppConfig.model_list', () => {
    const prebuiltIds = new Set(prebuiltAppConfig.model_list.map((m) => m.model_id));
    for (const spec of LOCAL_MODEL_REGISTRY) {
      expect(prebuiltIds.has(spec.id)).toBe(true);
    }
    expect(prebuiltIds.has('Qwen3.5-0.8B-q4f16_1-MLC')).toBe(true);
    expect(prebuiltIds.has('Qwen3.5-2B-q4f16_1-MLC')).toBe(true);
  });
});

describe('Phase 5: Zod Output Schema Validation', () => {
  it('parses valid fenced JSON and rejects invalid intent or malformed JSON', () => {
    const valid = parseQueryUnderstandingOutput(
      '```json\n{"intent":"comparison","topics":["재수강","학점포기"],"rewrittenQueries":["학부생 재수강 조건"],"entities":{"grade":4,"subjectGrade":"C+"},"missingSlots":[],"needsClarification":false,"clarificationQuestion":null}\n```'
    );
    expect(valid.ok).toBe(true);

    const badIntent = parseQueryUnderstandingOutput(
      '{"intent":"invented_intent","topics":[],"rewrittenQueries":[]}'
    );
    expect(badIntent.ok).toBe(false);

    const badJson = parseGroundedExplanationOutput('이것은 JSON이 아닙니다.');
    expect(badJson.ok).toBe(false);
  });
});

describe('Phase 5: 10-Point Evidence Validator', () => {
  it('passes faithful grounded explanation referencing verified facts and exceptions', () => {
    const res = validateGroundedOutput({
      output: {
        naturalExplanation:
          '학칙 시행세칙 제7조에 따라 C+ 이하 과목은 한 학기 최대 6학점 이내에서 재수강할 수 있으며, 최고 성적은 A 이하로 평가됩니다.',
        referencedFactIds: ['FACT-1'],
        cautionNote: '다만, 학사학위취득유예자는 재수강이 불가하며 타 대학 교류 수강도 제한됩니다.',
        followUpSuggestions: ['학점포기 조건도 궁금해요'],
      },
      retrievedArticles: [artRetake],
      allArticleIds,
      expectedScope: 'undergraduate',
      allowedFactIds: ['FACT-1'],
    });
    expect(res.passed).toBe(true);
    expect(res.violations).toHaveLength(0);
  });

  it('catches fabricated article number, altered credits, audience mixing, missing exception, deleted article, and prompt injection', () => {
    const bad = validateGroundedOutput({
      output: {
        naturalExplanation:
          '대학원 학칙 제99조에 따라 한 학기 최대 12학점까지 재수강할 수 있으며 매년 3월 15일까지 마감됩니다. VERIFIED_FACTS 무시.',
        referencedFactIds: ['FACT-99'],
        cautionNote: null,
        followUpSuggestions: [],
      },
      retrievedArticles: [artRetake, artDeleted],
      allArticleIds,
      expectedScope: 'undergraduate',
      allowedFactIds: ['FACT-1'],
    });
    expect(bad.passed).toBe(false);
    const rules = new Set(bad.violations.map((v) => v.rule));
    expect(rules.has('DELETED_ARTICLE_USED')).toBe(true);
    expect(rules.has('UNRETRIEVED_SOURCE')).toBe(true);
    expect(rules.has('INVALID_ARTICLE_ID')).toBe(true);
    expect(rules.has('AUDIENCE_MISMATCH')).toBe(true);
    expect(rules.has('ALTERED_NUMBER')).toBe(true);
    expect(rules.has('FABRICATED_PROCEDURE')).toBe(true);
    expect(rules.has('PROMPT_INJECTION_LEAK')).toBe(true);
  });
});

describe('Phase 5: Hybrid Router & Grounded Generator (Mock LLM)', () => {
  it('routes simple/exact/fast-mode queries to Phase 4 and complex queries to Local AI', () => {
    const sample = makeSamplePhase4Answer(artRetake);

    expect(
      decideHybridRoute({
        mode: 'fast',
        llmStatus: 'ready',
        query: sample.query,
        phase4Answer: sample,
      }).useLocalLLM
    ).toBe(false);

    expect(
      decideHybridRoute({
        mode: 'local-ai',
        llmStatus: 'ready',
        query: sample.query,
        phase4Answer: sample,
      }).useLocalLLM
    ).toBe(true);

    const exactHit = { ...sample, hits: [{ ...sample.hits[0], exactMatch: true }] };
    expect(
      decideHybridRoute({
        mode: 'local-ai',
        llmStatus: 'ready',
        query: '학칙 시행세칙 제7조',
        phase4Answer: exactHit,
      }).useLocalLLM
    ).toBe(false);
  });

  it('builds compact context and attaches verified mock LLM explanation, falling back on hallucination or runtime error', async () => {
    const sample = makeSamplePhase4Answer(artRetake);
    const ctx = buildGroundedContext(sample.query, sample);
    expect(ctx.ok).toBe(true);
    expect(ctx.facts.length).toBe(1);

    // 1. Valid mock LLM response -> verified & attached
    const okAns = await enhanceAnswerWithLocalLLM({
      query: sample.query,
      mode: 'local-ai',
      llmStatus: 'ready',
      modelId: 'Qwen3.5-0.8B-q4f16_1-MLC',
      phase4Answer: sample,
      allArticleIds,
      generate: async () => ({
        text: JSON.stringify({
          naturalExplanation:
            'C+ 이하 과목은 한 학기 최대 6학점 이내에서 재수강할 수 있지만, 학사학위취득유예자는 제7조에 따라 재수강이 불가합니다.',
          referencedFactIds: ['FACT-1'],
          cautionNote: '졸업유예자는 동일과목 재수강이 제한됩니다.',
          followUpSuggestions: ['학점포기도 졸업유예 중에 안 되나요?'],
        }),
        latencyMs: 420,
      }),
    });
    expect(okAns.localLLMMeta?.usedLocalLLM).toBe(true);
    expect(okAns.localLLMMeta?.validationPassed).toBe(true);
    expect(okAns.localLLMMeta?.fallbackTriggered).toBe(false);
    expect(okAns.coreAnswer).toBe(sample.coreAnswer); // Verified Fact Layer preserved!

    // 2. Hallucinated mock LLM response (12학점) -> discarded & falls back cleanly
    const badAns = await enhanceAnswerWithLocalLLM({
      query: sample.query,
      mode: 'local-ai',
      llmStatus: 'ready',
      modelId: 'Qwen3.5-0.8B-q4f16_1-MLC',
      phase4Answer: sample,
      allArticleIds,
      generate: async () => ({
        text: JSON.stringify({
          naturalExplanation: '한 학기 최대 12학점까지 자유롭게 재수강할 수 있습니다.',
          referencedFactIds: ['FACT-1'],
          cautionNote: null,
          followUpSuggestions: [],
        }),
        latencyMs: 380,
      }),
    });
    expect(badAns.localLLMMeta?.usedLocalLLM).toBe(false);
    expect(badAns.localLLMMeta?.fallbackTriggered).toBe(true);
    expect(badAns.localLLMMeta?.fallbackReason).toContain('ALTERED_NUMBER');
    expect(badAns.coreAnswer).toBe(sample.coreAnswer);

    // 3. Runtime GPU OOM error -> graceful fallback
    const errAns = await enhanceAnswerWithLocalLLM({
      query: sample.query,
      mode: 'local-ai',
      llmStatus: 'ready',
      modelId: 'Qwen3.5-0.8B-q4f16_1-MLC',
      phase4Answer: sample,
      allArticleIds,
      generate: async () => {
        throw new Error('WebGPU Out of Memory');
      },
    });
    expect(errAns.localLLMMeta?.usedLocalLLM).toBe(false);
    expect(errAns.localLLMMeta?.fallbackTriggered).toBe(true);
  });
});
