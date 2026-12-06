import type { DialogueState, EvidenceUnitKind } from '../../types/conversation';
import type { Article, StructuredAnswer } from '../../types/regulation';
import { VERIFIED_DEPARTMENT_NOTICES, buildNoticeEvidence } from '../personal/noticeEngine';
import type { ResponsePlan } from './responsePlanner';

export interface GroundedFactBlock {
  factId: string;
  articleId: string;
  sourceKind: 'regulation_article' | 'regulation_paragraph' | 'regulation_table_row' | 'official_life' | 'verified_notice';
  regulationLabel: string;
  audience: 'undergraduate' | 'graduate' | 'all';
  summaryOrExcerpt: string;
  conditions: string[];
  exceptions: string[];
  revisionDate: string;
  officialUrl?: string;
}

export interface BuiltLLMContext {
  ok: boolean;
  reason?: string;
  facts: GroundedFactBlock[];
  userPrompt: string;
  estimatedTokens: number;
}

const MAX_CONTEXT_CHARS = 3600;

const KIND_LABELS: Record<GroundedFactBlock['sourceKind'], string> = {
  regulation_article: '공식 학칙·시행세칙 조항',
  regulation_paragraph: '공식 학칙·시행세칙 항/문단',
  regulation_table_row: '공식 규정 표 행',
  official_life: '공식 학교생활·혜택 안내',
  verified_notice: '검수된 학과 공식 공지',
};

function mapUnitKind(kind: EvidenceUnitKind): GroundedFactBlock['sourceKind'] {
  if (kind === 'table_row') return 'regulation_table_row';
  if (kind === 'paragraph' || kind === 'item') return 'regulation_paragraph';
  if (kind === 'life_item') return 'official_life';
  if (kind === 'notice') return 'verified_notice';
  return 'regulation_article';
}

/**
 * P0-2: Builds a compact, verified-evidence prompt context directly from:
 * 1) Selected EvidenceUnits (paragraphs, table rows, official life items, verified department notices)
 * 2) Selected official Articles
 * 3) Clearly separated User Constraints & Deterministic Calculations (distinct from official literature)
 * Never requires primaryArticle when valid official life items or verified notices exist.
 */
export function buildGroundedContext(
  query: string,
  answer: StructuredAnswer,
  selectedArticles?: Article[],
  plan?: ResponsePlan,
  state?: Partial<DialogueState>,
  history: import('../../types/conversation').ConversationHistoryMessage[] = []
): BuiltLLMContext {
  const articles =
    selectedArticles && selectedArticles.length > 0
      ? selectedArticles.filter((a) => a.status === 'active')
      : [
          ...(answer.primaryArticle ? [answer.primaryArticle] : []),
          ...answer.secondaryArticles.slice(0, 1),
        ].filter((a) => a.status === 'active');

  const evidenceUnits = answer.conversationMeta?.evidenceUnits ?? [];
  const lifeHits = answer.lifeItems ?? [];
  const lifeById = new Map(lifeHits.map((h) => [h.item.id, h.item]));
  const noticeById = new Map(VERIFIED_DEPARTMENT_NOTICES.map((n) => [n.id, n]));

  const facts: GroundedFactBlock[] = [];
  let seq = 1;

  // 1. Official regulation articles
  for (const art of articles) {
    facts.push({
      factId: `FACT-${seq++}`,
      articleId: art.id,
      sourceKind: 'regulation_article',
      regulationLabel: `${art.regulation_name} ${art.article_number}(${art.article_title})`,
      audience: art.audience,
      summaryOrExcerpt: art.summary || art.display_text.slice(0, 280),
      conditions: art.conditions.slice(0, 3),
      exceptions: art.exceptions.slice(0, 3),
      revisionDate: art.revision_date,
      officialUrl: 'https://rule.dankook.ac.kr/',
    });
  }

  // 2. Fine-grained EvidenceUnits — prioritize table rows, official life items, and verified notices BEFORE generic paragraphs
  const kindPriority: Record<EvidenceUnitKind, number> = {
    table_row: 0,
    notice: 1,
    life_item: 2,
    paragraph: 3,
    item: 4,
    article: 5,
  };
  const prioritizedUnits = [...evidenceUnits].sort(
    (a, b) => (kindPriority[a.kind] ?? 9) - (kindPriority[b.kind] ?? 9) || b.relevanceScore - a.relevanceScore
  );

  const seenUnitIds = new Set<string>();
  for (const u of prioritizedUnits) {
    if (seenUnitIds.has(u.id)) continue;
    seenUnitIds.add(u.id);

    // Include table rows, official life items, verified notices, and top matched paragraphs
    if (u.kind === 'table_row') {
      facts.push({
        factId: `FACT-${seq++}`,
        articleId: u.id,
        sourceKind: mapUnitKind(u.kind),
        regulationLabel: u.sourceLabel,
        audience: answer.scope,
        summaryOrExcerpt: u.text.slice(0, 320),
        conditions: [],
        exceptions: [],
        revisionDate: answer.revisionDate ?? '2026-08-31',
        officialUrl: 'https://rule.dankook.ac.kr/',
      });
    } else if (u.kind === 'life_item' && u.lifeItemId) {
      const li = lifeById.get(u.lifeItemId);
      facts.push({
        factId: `FACT-${seq++}`,
        articleId: u.id,
        sourceKind: 'official_life',
        regulationLabel: u.sourceLabel,
        audience: 'all',
        summaryOrExcerpt: u.text.slice(0, 320),
        conditions: li?.conditions.slice(0, 2) ?? [],
        exceptions: li?.exceptions.slice(0, 2) ?? [],
        revisionDate: li?.expires_at
          ? `검수 ${li.last_verified_at} / 유효 ~${li.expires_at}`
          : li?.last_verified_at ?? '검수 완료',
        officialUrl: li?.source_url,
      });
    } else if (u.kind === 'notice' && u.noticeId) {
      const notice = noticeById.get(u.noticeId);
      const noticeEvidence = notice ? buildNoticeEvidence(notice, u.noticePolicyOnly) : null;
      facts.push({
        factId: `FACT-${seq++}`,
        articleId: u.id,
        sourceKind: 'verified_notice',
        regulationLabel: u.sourceLabel,
        audience: 'undergraduate',
        summaryOrExcerpt: (noticeEvidence?.text ?? u.text).slice(0, 340),
        conditions: noticeEvidence?.conditions ?? [],
        exceptions: noticeEvidence?.exceptions.slice(0, 2) ?? [],
        revisionDate: noticeEvidence?.revisionLabel ?? '검수 완료',
        officialUrl: notice?.sourceUrl,
      });
    } else if (u.kind === 'paragraph' && facts.length < 6) {
      facts.push({
        factId: `FACT-${seq++}`,
        articleId: u.id,
        sourceKind: 'regulation_paragraph',
        regulationLabel: u.sourceLabel,
        audience: answer.scope,
        summaryOrExcerpt: u.text.slice(0, 260),
        conditions: [],
        exceptions: [],
        revisionDate: answer.revisionDate ?? '2026-08-31',
        officialUrl: 'https://rule.dankook.ac.kr/',
      });
    }

    if (facts.length >= 7) break;
  }

  // Fallback: if no evidenceUnits were attached yet but verified lifeItems exist on answer
  if (facts.length === 0 && lifeHits.length > 0) {
    for (const hit of lifeHits.slice(0, 2)) {
      const li = hit.item;
      facts.push({
        factId: `FACT-${seq++}`,
        articleId: `LIFE:${li.id}`,
        sourceKind: 'official_life',
        regulationLabel: `${li.title} (${li.department})`,
        audience: 'all',
        summaryOrExcerpt: li.summary,
        conditions: li.conditions.slice(0, 2),
        exceptions: li.exceptions.slice(0, 2),
        revisionDate: li.expires_at
          ? `검수 ${li.last_verified_at} / 유효 ~${li.expires_at}`
          : li.last_verified_at,
        officialUrl: li.source_url,
      });
    }
  }

  if (!answer.isGrounded || facts.length === 0) {
    return {
      ok: false,
      reason: '선별된 공식 근거(조항·표 행·생활정보·공지)가 없어 생성형 설명을 생략합니다.',
      facts: [],
      userPrompt: '',
      estimatedTokens: 0,
    };
  }

  const factBlocksText = facts
    .map((f) =>
      [
        `[${f.factId}] (${KIND_LABELS[f.sourceKind]} | ID: ${f.articleId}) ${f.regulationLabel} | 대상: ${f.audience === 'undergraduate' ? '학부' : f.audience === 'graduate' ? '대학원' : '전체'} | 기준/유효: ${f.revisionDate}${f.officialUrl ? ` | 공식링크: ${f.officialUrl}` : ''}`,
        `- 내용: ${f.summaryOrExcerpt}`,
        f.conditions.length > 0 ? `- 조건: ${f.conditions.join(' / ')}` : '',
        f.exceptions.length > 0 ? `- 예외: ${f.exceptions.join(' / ')}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    )
    .join('\n\n');

  // Separate User Constraints & Deterministic Calculation clearly from Official Literature
  const userContextLines: string[] = [];
  const understanding = answer.conversationMeta?.understanding;
  if (understanding) {
    if (understanding.requestedFacts.length > 0) {
      userContextLines.push(`- 요청 항목: ${understanding.requestedFacts.join(', ')}`);
    }
    if (understanding.explicitConstraints.length > 0) {
      userContextLines.push(`- 사용자 명시 조건: ${understanding.explicitConstraints.join(', ')}`);
    }
  }
  const calc = answer.conversationMeta?.calculationResult;
  if (calc) {
    userContextLines.push(`- 결정론적 계산 결과(${calc.title}): ${calc.headline} (${calc.details.join('; ')})`);
  }

  const sufficiency = answer.conversationMeta?.evidenceSufficiency;
  if (sufficiency && sufficiency.unsupportedFacts.length > 0) {
    userContextLines.push(`- 근거 미확인 항목(단정 금지): ${sufficiency.unsupportedFacts.join(', ')}`);
  }

  const lines = [
    history.length ? `[대화 맥락 — 이전 안내는 공식 근거가 아닙니다]\n${history.slice(-4).map(m => `${m.role === 'user' ? '사용자' : '이전 안내'}: ${(m.answer?.localLLMMeta?.naturalExplanation ?? m.text).slice(0,200)}`).join('\n')}` : '',
    `질문: ${query}`,
    state?.activeTopic ? `현재 주제: ${state.activeTopic}` : '',
    plan ? `답변 지침: ${plan.lengthDirective} (본문에 FACT-1 같은 내부 ID를 절대 쓰지 마세요.)` : '',
    userContextLines.length > 0 ? `\n[사용자 조건 및 결정론적 계산 — 공식 문헌과 구분]\n${userContextLines.join('\n')}` : '',
    '',
    '[공식 근거 문헌]',
    factBlocksText,
  ].filter(Boolean);

  let userPrompt = lines.join('\n');

  // Trim low-priority paragraph units if over budget before ever failing
  if (userPrompt.length > MAX_CONTEXT_CHARS && facts.length > 2) {
    const compactFacts = facts.slice(0, 4);
    // Required conditions and exclusions must survive compression.
    const compactText = compactFacts
      .map(
        (f) =>
          `[${f.factId}] (${KIND_LABELS[f.sourceKind]}) ${f.regulationLabel} | ${f.revisionDate}\n- 내용: ${f.summaryOrExcerpt.slice(0, 220)}\n- 조건: ${f.conditions.join(' / ')}\n- 예외: ${f.exceptions.join(' / ')}`
      )
      .join('\n\n');
    userPrompt = [
      `질문: ${query}`,
      plan ? `답변 지침: ${plan.lengthDirective}` : '',
      userContextLines.length > 0 ? `[사용자 조건 및 결정론적 계산 — 공식 문헌과 구분]\n${userContextLines.join('\n')}` : '',
      '[공식 근거 문헌]',
      compactText,
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (userPrompt.length > MAX_CONTEXT_CHARS) {
    return {
      ok: false,
      reason: '근거 컨텍스트가 토큰 예산을 초과하여 예외 누락 방지를 위해 기본 검수 답변을 사용합니다.',
      facts,
      userPrompt: '',
      estimatedTokens: Math.ceil(userPrompt.length / 2),
    };
  }

  return {
    ok: true,
    facts: facts.filter(f => userPrompt.includes(`[${f.factId}]`)),
    userPrompt,
    estimatedTokens: Math.ceil(userPrompt.length / 2),
  };
}
