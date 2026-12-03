import type {
  Article,
  AudienceScope,
  RankedHit,
  SearchMode,
  StructuredAnswer,
  TableRecord,
} from '../types/regulation';
import { evaluateConfidence } from './confidence';
import { expandRelatedArticles } from './referenceSearch';

export const UNGROUNDED_MESSAGE =
  '현재 등록된 학칙 및 시행세칙에서 질문에 대한 명확한 근거를 찾지 못했습니다. 관련 규정을 직접 확인하거나 담당 학사 부서에 문의해 주세요.';

const OFFICIAL_URL = 'https://rule.dankook.ac.kr/';

function formatAudienceLabel(audience: 'undergraduate' | 'graduate', regId: string): string {
  if (regId === '2-1-1') return '학부 중심 (단국대학교 학칙)';
  if (regId === '2-1-2') return '학부생 (학칙 시행세칙)';
  if (regId === '2-1-3') return '대학원생 (대학원 학칙)';
  if (regId === '2-1-4') return '대학원생 (대학원 학칙 시행세칙)';
  return audience === 'undergraduate' ? '학부생' : '대학원생';
}

function buildCoreSnippet(article: Article, matchedParagraph?: number | null): string {
  if (article.review_status === 'verified' && article.summary) {
    return article.summary;
  }
  // For pending (unreviewed) articles, return verbatim grounded excerpt from the matched paragraph or article body
  if (matchedParagraph && article.paragraphs.length > 0) {
    const para = article.paragraphs.find((p) => p.number === matchedParagraph);
    if (para) {
      const prefix = `${article.regulation_name} ${article.article_number}(${article.article_title}) 제${para.number}항 원문 근거: `;
      return prefix + para.text.slice(0, 320) + (para.text.length > 320 ? '…' : '');
    }
  }
  const body = article.display_text;
  const prefix = `${article.regulation_name} ${article.article_number}(${article.article_title}) 원문 근거: `;
  return prefix + body.slice(0, 320) + (body.length > 320 ? '…' : '');
}

export function buildStructuredResponse(params: {
  query: string;
  scope: AudienceScope;
  mode: SearchMode;
  hits: RankedHit[];
  latencyMs: number;
  articleMap: Map<string, Article>;
  tableMap: Map<string, TableRecord>;
}): StructuredAnswer {
  const { query, scope, mode, hits, latencyMs, articleMap, tableMap } = params;
  const confidence = evaluateConfidence(hits, mode);

  if (confidence === 'none' || hits.length === 0) {
    return {
      query,
      scope,
      mode,
      confidence: 'none',
      latencyMs,
      isGrounded: false,
      coreAnswer: UNGROUNDED_MESSAGE,
      audienceLabel:
        scope === 'undergraduate'
          ? '학부 규정 검색 범위'
          : scope === 'graduate'
            ? '대학원 규정 검색 범위'
            : '전체 규정 검색 범위',
      needsScopeClarification: false,
      conditions: [],
      exceptions: [],
      primaryArticle: null,
      secondaryArticles: [],
      relatedArticles: [],
      tables: [],
      revisionDate: null,
      effectiveDate: null,
      additionalNotes: [
        '등록된 문서는 학칙(2-1-1), 학칙 시행세칙(2-1-2), 대학원 학칙(2-1-3), 대학원 학칙 시행세칙(2-1-4) 4종입니다.',
        '기숙사, 장학금 세부 기준, 도서관, 셔틀버스 등 학칙 외 생활 규정은 규정관리시스템 또는 담당 부서에 문의해 주세요.',
      ],
      suggestedQuestions: [
        '몇 번 결석하면 F를 받나요?',
        'C+ 과목도 재수강할 수 있나요?',
        '학사경고를 몇 번 받으면 제적되나요?',
        '석사과정은 몇 학점을 이수해야 하나요?',
      ],
      officialSourceUrl: OFFICIAL_URL,
      hits: [],
    };
  }

  const topArticles = hits
    .map((h) => ({ hit: h, article: articleMap.get(h.articleId) }))
    .filter((x): x is { hit: RankedHit; article: Article } => Boolean(x.article));

  const primary = topArticles[0];
  const secondary = topArticles.slice(1, 4).map((x) => x.article);

  // Detect if 'all' scope returned both undergraduate and graduate strong candidates
  const audiencesInTop = new Set(topArticles.slice(0, 3).map((x) => x.article.audience));
  const needsScopeClarification = scope === 'all' && audiencesInTop.size > 1;

  const relatedArticles = expandRelatedArticles(
    [primary.article.id, ...secondary.slice(0, 1).map((a) => a.id)],
    articleMap,
    scope === 'all' ? primary.article.audience : scope,
    5
  );

  const tables: TableRecord[] = [];
  for (const tid of primary.article.tables) {
    const t = tableMap.get(tid);
    if (t) tables.push(t);
  }

  const additionalNotes: string[] = [];
  if (primary.article.review_status === 'pending') {
    additionalNotes.push(
      '이 조항은 별도 검수 요약이 등록되지 않은 조항으로, 공식 규정 원문 발췌 중심으로 안내합니다.'
    );
  }
  if (primary.article.external_references.length > 0) {
    additionalNotes.push(
      `본 조항은 외부 규정(${primary.article.external_references.slice(0, 3).join(', ')})을 참조하고 있습니다. 세부 기준은 해당 규정을 함께 확인해 주세요.`
    );
  }
  if (mode === 'lexical-only') {
    additionalNotes.push(
      '현재 AI 의미 검색 모델이 미로딩 상태이거나 비활성화되어 키워드·유의어 기반 검색으로 응답했습니다.'
    );
  }
  if (needsScopeClarification) {
    additionalNotes.push(
      '학부와 대학원 규정이 서로 다를 수 있습니다. 상단에서 [학부생] 또는 [대학원생] 범위를 선택하면 더 정확한 조항을 확인할 수 있습니다.'
    );
  }

  // Gather follow-up questions from primary + related articles
  const suggestedQuestions: string[] = [];
  for (const q of primary.article.example_questions) {
    if (q !== query && !suggestedQuestions.includes(q)) suggestedQuestions.push(q);
  }
  for (const rel of relatedArticles) {
    for (const q of rel.article.example_questions) {
      if (q !== query && !suggestedQuestions.includes(q) && suggestedQuestions.length < 4) {
        suggestedQuestions.push(q);
      }
    }
  }

  return {
    query,
    scope,
    mode,
    confidence,
    latencyMs,
    isGrounded: true,
    coreAnswer: buildCoreSnippet(primary.article, primary.hit.matchedParagraph),
    audienceLabel: formatAudienceLabel(primary.article.audience, primary.article.regulation_id),
    needsScopeClarification,
    conditions: primary.article.conditions,
    exceptions: primary.article.exceptions,
    primaryArticle: primary.article,
    secondaryArticles: secondary,
    relatedArticles,
    tables,
    revisionDate: primary.article.revision_date,
    effectiveDate: primary.article.effective_date,
    additionalNotes,
    suggestedQuestions: suggestedQuestions.slice(0, 4),
    officialSourceUrl: primary.article.source_url || OFFICIAL_URL,
    hits,
  };
}
