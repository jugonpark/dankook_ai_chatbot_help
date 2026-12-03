import type { Article, AudienceScope } from '../types/regulation';

export interface LexicalHit {
  articleId: string;
  score: number;
  bm25Score: number;
  ngramScore: number;
  exactMatch: boolean;
}

interface DocIndexEntry {
  articleId: string;
  regulationId: string;
  regulationName: string;
  audience: 'undergraduate' | 'graduate';
  articleNumber: string;
  articleNumberCompact: string;
  titleLower: string;
  termFreqs: Map<string, number>;
  docLen: number;
  ngrams: Set<string>;
}

// Student everyday expressions mapped to official DKU regulation terms.
// Distinct systems (e.g. 학점포기 vs 재수강, 휴학 vs 학사학위취득유예) are strictly kept separate.
const QUERY_EXPANSIONS: Array<[RegExp, string[]]> = [
  [/학고/, ['학사경고']],
  [/씨[플쁠]|c\+|C\+/i, ['C+', '동일과목', '재수강']],
  [/(?<!전과.*)다시\s*[듣들]|재이수/, ['재수강', '동일과목']],
  [/성적[을를이가]?\s*(?:지우|삭제)|과목[을를이가]?\s*(?:지우|삭제)|학점[을를이가]?\s*(?:지우|삭제)/, ['학점포기']],
  [/졸업[을를이가]?\s*(?:미루|연기|유예)|졸업유예/, ['학사학위취득', '유예']],
  [/유고결석|공결|병결|아파서\s*(?:결석|수업|빠)/, ['유고결석', '출석인정']],
  [/(?<!유고)(?<!공결.*)(?:결석|안\s*나가|f\s*받|출석\s*미달)/i, ['결석', '출석', '시험자격', '과락']],
  [/잘리|짤리|짤림|퇴학|제적/, ['제적', '학사경고']],
  [/학과[을를]?\s*옮|과[을를]?\s*바꾸|전과/, ['전부(과)', '전과']],
  [/복전|복수\s*전공/, ['다전공', '복수전공']],
  [/부전|부\s*전공/, ['다전공', '부전공']],
  [/한\s*학기[에]?\s*최대\s*몇\s*학점|최대\s*몇\s*학점|몇\s*학점까지\s*수강|학기당\s*(?:최대|수강)/, ['학기당', '수강학점', '취득학점']],
  [/석사.*(?:몇\s*학점|이수|취득)|박사.*(?:몇\s*학점|이수|취득)|통합과정.*(?:몇\s*학점|이수|취득)/, ['취득학점', '연구지도학점', '석사학위과정', '박사학위과정']],
  [/군\s*휴학|군대\s*휴학/, ['입대휴학', '휴학기간']],
  [/빨리\s*졸업|조졸/, ['조기졸업']],
  [/등록금|학비/, ['등록금', '수업연한']],
];

const QUERY_STOPWORDS = new Set([
  '어떻게', '되나요', '하나요', '인가요', '있나요', '알려줘', '알려주세요', '보여줘',
  '무엇인가요', '언제', '얼마인가요', '경우', '기준', '방법', '내용', '관련', '대한',
]);

const ARTICLE_NUM_RE = /(?:(대학원\s*학칙\s*시행세칙|대학원\s*학칙|학칙\s*시행세칙|시행세칙|학칙)\s*)?제?\s*(\d+)\s*조(?:\s*의\s*(\d+))?/;
const REG_CODE_RE = /\b(2-1-[1-4])\b/;

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[·․ㆍ･]/g, ' ')
    .replace(/[^\p{L}\p{N}+()\- ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(text: string): string[] {
  const norm = normalizeText(text);
  if (!norm) return [];
  const raw = norm.split(/\s+/);
  const tokens: string[] = [];
  for (const w of raw) {
    if (!w) continue;
    tokens.push(w);
    // Strip common Korean particles/endings for better recall on natural queries
    const stripped = w.replace(
      /(은|는|이|가|을|를|의|에|에서|으로|로|와|과|도|만|까지|부터|이나|나|하면|하나요|인가요|되나요|있나요|할까요|받나요|어야|해야)$/,
      ''
    );
    if (stripped.length >= 2 && stripped !== w) {
      tokens.push(stripped);
    }
  }
  return tokens;
}

export function charNgrams(text: string, n = 2): Set<string> {
  const compact = normalizeText(text).replace(/\s+/g, '');
  const grams = new Set<string>();
  if (compact.length < n) {
    if (compact) grams.add(compact);
    return grams;
  }
  for (let i = 0; i <= compact.length - n; i++) {
    grams.add(compact.slice(i, i + n));
  }
  return grams;
}

export function expandQueryTokens(query: string): string[] {
  const base = tokenize(query);
  const extra: string[] = [];
  for (const [pattern, additions] of QUERY_EXPANSIONS) {
    if (pattern.test(query)) {
      for (const term of additions) {
        extra.push(...tokenize(term));
      }
    }
  }
  return [...base, ...extra];
}

export class LexicalSearchEngine {
  private docs: DocIndexEntry[] = [];
  private df = new Map<string, number>();
  private avgDocLen = 1;
  private k1 = 1.5;
  private b = 0.75;

  constructor(articles: Article[]) {
    const active = articles.filter((a) => a.status === 'active');
    let totalLen = 0;

    for (const a of active) {
      // Weight title, chapter, keywords, synonyms higher by repeating them in the lexical index
      const weightedText = [
        a.regulation_name,
        a.chapter,
        a.article_number,
        a.article_title,
        a.article_title,
        a.article_title,
        a.keywords.join(' '),
        a.keywords.join(' '),
        a.synonyms.join(' '),
        a.synonyms.join(' '),
        a.summary,
        a.display_text,
      ].join(' ');

      const tokens = tokenize(weightedText);
      const tf = new Map<string, number>();
      for (const t of tokens) {
        tf.set(t, (tf.get(t) ?? 0) + 1);
      }
      for (const term of tf.keys()) {
        this.df.set(term, (this.df.get(term) ?? 0) + 1);
      }

      const ngramSource = `${a.regulation_name} ${a.chapter} ${a.article_title} ${a.keywords.join(' ')} ${a.synonyms.join(' ')} ${a.summary}`;
      const ngrams = charNgrams(ngramSource, 2);

      totalLen += tokens.length;
      this.docs.push({
        articleId: a.id,
        regulationId: a.regulation_id,
        regulationName: a.regulation_name,
        audience: a.audience,
        articleNumber: a.article_number,
        articleNumberCompact: a.article_number.replace(/\s+/g, ''),
        titleLower: normalizeText(a.article_title),
        termFreqs: tf,
        docLen: tokens.length,
        ngrams,
      });
    }

    this.avgDocLen = this.docs.length > 0 ? totalLen / this.docs.length : 1;
  }

  public search(query: string, scope: AudienceScope = 'all', topK = 15): LexicalHit[] {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const queryTokens = expandQueryTokens(trimmed).filter((t) => !QUERY_STOPWORDS.has(t));
    const uniqueQueryTerms = Array.from(new Set(queryTokens));
    const qNgrams = charNgrams(trimmed, 2);

    // Detect explicit article number or regulation code in query
    const artMatch = trimmed.match(ARTICLE_NUM_RE);
    const regCodeMatch = trimmed.match(REG_CODE_RE);
    let targetArtCompact: string | null = null;
    let targetRegPrefix: string | null = null;
    if (artMatch) {
      targetRegPrefix = artMatch[1] ? artMatch[1].replace(/\s+/g, '') : null;
      targetArtCompact = artMatch[3] ? `제${artMatch[2]}조의${artMatch[3]}` : `제${artMatch[2]}조`;
    }
    const targetRegCode = regCodeMatch ? regCodeMatch[1] : null;

    const N = this.docs.length;
    const hits: LexicalHit[] = [];

    for (const doc of this.docs) {
      if (scope !== 'all' && doc.audience !== scope) continue;

      // 1. BM25
      let bm25 = 0;
      for (const term of uniqueQueryTerms) {
        const tf = doc.termFreqs.get(term) ?? 0;
        if (tf === 0) continue;
        const df = this.df.get(term) ?? 0;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        const denom = tf + this.k1 * (1 - this.b + this.b * (doc.docLen / this.avgDocLen));
        bm25 += idf * ((tf * (this.k1 + 1)) / denom);
      }

      // 2. Character 2-gram recall on title/keywords/synonyms/summary (helps typos & compound words)
      let ngramOverlap = 0;
      if (qNgrams.size > 0) {
        let common = 0;
        for (const g of qNgrams) {
          if (doc.ngrams.has(g)) common++;
        }
        ngramOverlap = common / qNgrams.size;
      }

      // 3. Exact article number / regulation match
      let exactMatch = false;
      let exactBoost = 0;
      if (targetArtCompact && doc.articleNumberCompact === targetArtCompact) {
        const regCompact = doc.regulationName.replace(/\s+/g, '');
        const prefixMatchesExactReg =
          targetRegPrefix !== null &&
          (regCompact === targetRegPrefix ||
            (targetRegPrefix === '시행세칙' && regCompact.endsWith('시행세칙')) ||
            (targetRegPrefix === '세칙' && regCompact.endsWith('시행세칙')));
        if (!targetRegPrefix && !targetRegCode) {
          exactMatch = true;
          exactBoost = 15;
        } else if ((targetRegCode && doc.regulationId === targetRegCode) || prefixMatchesExactReg) {
          exactMatch = true;
          exactBoost = 28;
        } else {
          exactBoost = 2;
        }
      } else if (targetRegCode && doc.regulationId === targetRegCode) {
        exactBoost = 3;
      }

      const combined = bm25 + ngramOverlap * 4.5 + exactBoost;
      if (combined > 0.25) {
        hits.push({
          articleId: doc.articleId,
          score: combined,
          bm25Score: bm25,
          ngramScore: ngramOverlap,
          exactMatch,
        });
      }
    }

    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, topK);
  }
}
