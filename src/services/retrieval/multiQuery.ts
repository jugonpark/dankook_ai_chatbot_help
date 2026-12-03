import type { ConversationTopic } from '../../types/conversation';
import type { AudienceScope, RankedHit } from '../../types/regulation';

export interface MultiQueryPlan {
  originalQuery: string;
  queries: Array<{
    text: string;
    weight: number;
    kind: 'original' | 'official_reformulation' | 'topic_context';
  }>;
  skippedExpansion: boolean;
}

const EXACT_ARTICLE_RE = /(?:2-1-[1-4]|제\s*\d+\s*조(?:\s*의\s*\d+)?)/;

// General colloquial / student-language -> official academic regulation terminology mappings.
// Designed for domain vocabulary bridging (not tied to individual test sentences).
const OFFICIAL_TERM_RULES: Array<[RegExp, string]> = [
  [/성적.*(?:출석|비중|비율|평점|등급)|평점.*(?:몇\s*점|기준)|B\+|A\+/i, '성적평균 분포 평가 등급 평점'],
  [/부정행위.*(?:학점|취소)|학점.*취소/, '학점인정 취소 부정행위'],
  [/부모|친인척|가족.*(?:강의|수업|수강)/, '수강신청 절차 특수관계인'],
  [/수료.*(?:학점|기준|인정)|[1-4]학년\s*수료/, '수료학점 이수기준'],
  [/조기졸업.*(?:탈락|떨어지|미달|등록금)/, '조기졸업 탈락자 등록'],
  [/유고결석|공결/, '유고결석자 출석인정'],
  [/창업휴학|육아휴학|일반휴학|입대휴학/, '휴학기간 휴학횟수'],
  [/해병대|군사학과.*휴학/, '휴학 예외 해병대군사학과'],
  [/전과.*(?:과목|이수|지정)/, '전부(과) 이수과목 과목이수'],
  [/학점\s*이월|이월제/, '수강신청학점이월제 학기당 수강학점'],
  [/졸업.*논문|학부.*졸업.*요건/, '졸업요건 학위수여 논문'],
  [/복수전공|복전|다전공.*(?:포기|학위|졸업)/, '다전공 학위수여 복수전공'],
  [/연계과정.*(?:연구지도|학점|감면)/, '학석사연계과정 취득학점 연구지도학점'],
  [/논문\s*심사\s*위원|심사위원/, '논문심사 논문심사위원'],
  [/통합과정.*(?:중도전환|전환)|석사.*통합과정/, '통합과정 중도전환선발지원자격 선발'],
  [/특수대학원.*(?:종류|설치|어떤)/, '대학원의 종류 교육목적 특수대학원'],
  [/온라인\s*강의|원격수업.*(?:출석|접속|F)/i, '시험자격 평가 출결관리 결석'],
];

const TOPIC_OFFICIAL_HINTS: Partial<Record<ConversationTopic, string>> = {
  retake: '동일과목 재수강 성적 상한',
  semester_retake: '학기재수강 승인 횟수',
  credit_waiver: '학점포기 W 처리 6학점',
  leave_of_absence: '휴학기간 휴학횟수 일반휴학',
  return_to_school: '복학 시기 절차',
  attendance: '시험자격 평가 결석 3분의 1',
  excused_absence: '유고결석자 출석인정 기한',
  probation_expulsion: '학사경고 제적 연속 3회',
  graduation: '졸업요건 수료학점 학위수여',
  graduation_deferral: '학사학위취득유예 연장 등록금',
  early_graduation: '조기졸업 신청자격 평점',
  course_credits: '학기당 수강학점 취득학점',
  transfer: '전부(과) 전과 이수과목',
  multi_major: '다전공 복수전공 부전공 학위수여',
};

/**
 * Generates up to 3 focused queries (original + optional official-term reformulation + optional topic context).
 * Skips expansion for exact article lookups or ultra-short canonical queries to avoid noise and latency.
 */
export function buildMultiQueryPlan(params: {
  query: string;
  scope: AudienceScope;
  activeTopic?: ConversationTopic | null;
  maxQueries?: number;
}): MultiQueryPlan {
  const original = params.query.trim();
  const maxQueries = Math.max(1, Math.min(4, params.maxQueries ?? 3));

  // Skip expansion for exact article references or very short canonical terms
  if (EXACT_ARTICLE_RE.test(original) || original.length <= 5 || maxQueries === 1) {
    return {
      originalQuery: original,
      queries: [{ text: original, weight: 1.0, kind: 'original' }],
      skippedExpansion: true,
    };
  }

  const queries: MultiQueryPlan['queries'] = [
    { text: original, weight: 1.0, kind: 'original' },
  ];

  // 1. Official regulation term reformulation (domain vocabulary bridging)
  const matchedTerms: string[] = [];
  for (const [pattern, official] of OFFICIAL_TERM_RULES) {
    if (pattern.test(original)) {
      matchedTerms.push(official);
    }
  }
  if (matchedTerms.length > 0 && queries.length < maxQueries) {
    const scopePrefix =
      params.scope === 'graduate' ? '대학원 ' : params.scope === 'undergraduate' ? '학부 ' : '';
    const reformulated = `${scopePrefix}${matchedTerms.slice(0, 2).join(' ')}`.trim();
    if (reformulated !== original) {
      queries.push({
        text: reformulated,
        weight: 0.72,
        kind: 'official_reformulation',
      });
    }
  }

  // 2. Topic-context query (only if activeTopic provides terms not already present verbatim)
  if (params.activeTopic && queries.length < maxQueries) {
    const hint = TOPIC_OFFICIAL_HINTS[params.activeTopic];
    if (hint) {
      const missingWords = hint.split(/\s+/).filter((w) => w.length >= 2 && !original.includes(w));
      if (missingWords.length >= 2) {
        queries.push({
          text: `${original} ${missingWords.slice(0, 3).join(' ')}`.trim(),
          weight: 0.55,
          kind: 'topic_context',
        });
      }
    }
  }

  return {
    originalQuery: original,
    queries,
    skippedExpansion: queries.length === 1,
  };
}

/**
 * Deduplicates and fuses RankedHit lists from multiple query variants using weighted RRF.
 * Preserves exactMatch priority and keeps the original query dominant.
 */
export function fuseMultiQueryRankings(
  rankedLists: Array<{ hits: RankedHit[]; weight: number }>,
  options: { k?: number; topK?: number } = {}
): RankedHit[] {
  const k = options.k ?? 60;
  const topK = options.topK ?? 15;
  const merged = new Map<string, RankedHit>();

  for (const { hits, weight } of rankedLists) {
    hits.forEach((hit, idx) => {
      const rank = idx + 1;
      const contribution = weight / (k + rank);
      const exactBonus = hit.exactMatch ? 0.08 * weight : 0;
      const existing = merged.get(hit.articleId);
      if (existing) {
        existing.score += contribution + exactBonus;
        existing.lexicalScore = Math.max(existing.lexicalScore, hit.lexicalScore);
        existing.semanticScore = Math.max(existing.semanticScore, hit.semanticScore);
        existing.exactMatch = existing.exactMatch || hit.exactMatch;
        if (existing.matchedParagraph === null && hit.matchedParagraph !== null) {
          existing.matchedParagraph = hit.matchedParagraph;
        }
      } else {
        merged.set(hit.articleId, {
          articleId: hit.articleId,
          score: contribution + exactBonus,
          lexicalScore: hit.lexicalScore,
          semanticScore: hit.semanticScore,
          exactMatch: hit.exactMatch,
          matchedParagraph: hit.matchedParagraph,
        });
      }
    });
  }

  const out = Array.from(merged.values());
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, topK);
}
