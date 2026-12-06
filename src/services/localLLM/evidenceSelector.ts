import type { ConversationTopic } from '../../types/conversation';
import type { LifeItemType, LifeSearchHit } from '../../types/life';
import type { Article, StructuredAnswer } from '../../types/regulation';

export interface SelectedEvidence {
  primaryArticle: Article | null;
  selectedArticles: Article[];
  candidateArticles: Article[]; // Other search hits kept separate from answer evidence
  filteredLifeItems: LifeSearchHit[];
  filteredFollowUps: string[];
}

// Strict topic -> allowed LifeItem types so unrelated services (e.g. 증명서 발급 on 재수강) never leak
const TOPIC_ALLOWED_LIFE_TYPES: Partial<Record<ConversationTopic, LifeItemType[]>> = {
  retake: [], // Retake is handled via GPA simulator shortcut, not generic campus services
  semester_retake: [],
  credit_waiver: ['academic_guide'],
  leave_of_absence: ['academic_guide'],
  return_to_school: ['academic_guide'],
  attendance: [],
  excused_absence: ['academic_guide'],
  probation_expulsion: [],
  graduation: ['graduation'],
  graduation_deferral: ['academic_guide', 'graduation'],
  early_graduation: ['graduation'],
  course_credits: ['academic_event'],
  transfer: ['academic_guide'],
  multi_major: ['academic_guide'],
  scholarship: ['scholarship'],
  student_benefit: ['student_benefit'],
  career: ['career'],
  extracurricular: ['extracurricular'],
  certificate: ['campus_service', 'academic_guide'],
};

function normalizeForDupCheck(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .trim();
}

function isNearDuplicateQuestion(candidate: string, askedList: string[]): boolean {
  const cNorm = normalizeForDupCheck(candidate);
  if (!cNorm) return true;

  const bigrams = (s: string): Set<string> => {
    const out = new Set<string>();
    for (let i = 0; i <= s.length - 2; i++) out.add(s.slice(i, i + 2));
    return out;
  };
  const cGrams = bigrams(cNorm);

  for (const asked of askedList) {
    const aNorm = normalizeForDupCheck(asked);
    if (!aNorm) continue;
    if (cNorm === aNorm || cNorm.includes(aNorm) || aNorm.includes(cNorm)) return true;

    const aGrams = bigrams(aNorm);
    if (aGrams.size >= 2 && cGrams.size >= 2) {
      let common = 0;
      for (const g of aGrams) if (cGrams.has(g)) common++;
      const containment = common / Math.min(aGrams.size, cGrams.size);
      if (containment >= 0.45) return true;
    }
  }
  return false;
}

/**
 * Selects ONLY directly relevant evidence articles, topic-aligned life items,
 * and non-redundant follow-up questions.
 */
export function selectEvidenceForAnswer(params: {
  answer: StructuredAnswer;
  activeTopic: ConversationTopic | null;
  recentUserQueries?: string[];
  preserveMultiQuestionSecondary?: boolean;
}): SelectedEvidence {
  const {
    answer,
    activeTopic,
    recentUserQueries = [],
    preserveMultiQuestionSecondary = false,
  } = params;
  const primary = answer.primaryArticle;

  if (!primary) {
    return {
      primaryArticle: null,
      selectedArticles: [],
      candidateArticles: [],
      filteredLifeItems: (answer.lifeItems ?? []).slice(0, 2),
      filteredFollowUps: answer.suggestedQuestions
        .filter((q) => !isNearDuplicateQuestion(q, [answer.query, ...recentUserQueries]))
        .slice(0, 3),
    };
  }

  const directRefIds = new Set(
    primary.related_articles
      .filter((r) => r.type === 'direct_reference' || r.type === 'regulation_pair')
      .map((r) => r.target_id)
  );
  const topScore = answer.hits[0]?.score ?? 0;
  const scoreMap = new Map(answer.hits.map((h) => [h.articleId, h.score]));
  const isComparison = answer.conversationMeta?.policyAction === 'COMPARE_SYSTEMS';
  const isComplexAdvice =
    /막학기|성적.*올리|어떻게\s*하는\s*게\s*좋|비교|차이|같이/.test(answer.query);
  const isFinalSemesterAdvice = /막학기/.test(answer.query) && /성적|평점|학점/.test(answer.query);

  const selectedArticles: Article[] = [primary];
  const candidateArticles: Article[] = [];

  for (const sec of answer.secondaryArticles) {
    if (sec.status !== 'active' || sec.id === primary.id) continue;
    const secScore = scoreMap.get(sec.id) ?? 0;
    const isExplicitlyRelated = directRefIds.has(sec.id);
    const isSameChapterAndClose =
      sec.regulation_id === primary.regulation_id &&
      sec.chapter === primary.chapter &&
      topScore > 0 &&
      secScore >= topScore * 0.85;

    if (
      selectedArticles.length < 2 &&
      (preserveMultiQuestionSecondary ||
        isComparison ||
        (isFinalSemesterAdvice && primary.id === 'DKU-2-1-2-ARTICLE-7' && sec.id === 'DKU-2-1-2-ARTICLE-7-3') ||
        isExplicitlyRelated ||
        (isComplexAdvice && isSameChapterAndClose))
    ) {
      selectedArticles.push(sec);
    } else {
      candidateArticles.push(sec);
    }
  }

  // Filter life items by activeTopic so irrelevant guides (e.g. 증명서 발급 on 재수강) never appear,
  // while preserving strongly matched campus-life hits (score >= 12 with direct keyword/title match)
  // even when a secondary word (e.g., "휴학생도 무료 MS 오피스", "비교과 졸업학점") triggered another topic.
  const allowedLifeTypes = activeTopic ? TOPIC_ALLOWED_LIFE_TYPES[activeTopic] : undefined;
  const queryLower = answer.query.toLowerCase();
  const filteredLifeItems = (answer.lifeItems ?? [])
    .filter(({ item, lexicalScore, semanticScore }) => {
      if (preserveMultiQuestionSecondary) {
        return true;
      }
      const directKeywordHit =
        item.keywords.some((k) => queryLower.includes(k.toLowerCase())) ||
        item.synonyms.some((s) => queryLower.includes(s.toLowerCase()));
      if ((lexicalScore >= 6.0 && directKeywordHit) || semanticScore >= 0.86) {
        return true;
      }
      if (allowedLifeTypes !== undefined) {
        if (allowedLifeTypes.length === 0) return false;
        if (!allowedLifeTypes.includes(item.type)) return false;
      }
      // Require strong relevance if a formal regulation already answered the question
      return item.related_ids.includes(primary.id) || directKeywordHit;
    })
    .slice(0, 2);

  // Deduplicate follow-up suggestions against current & recent user queries (max 2-3)
  const askedAll = [answer.query, ...recentUserQueries];
  const filteredFollowUps = answer.suggestedQuestions
    .filter((q) => !isNearDuplicateQuestion(q, askedAll))
    .slice(0, 3);

  return {
    primaryArticle: primary,
    selectedArticles,
    candidateArticles,
    filteredLifeItems,
    filteredFollowUps,
  };
}
