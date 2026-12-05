import type {
  EvidenceSufficiencyCheck,
  EvidenceSufficiencyStatus,
  EvidenceUnit,
  FactSupportItem,
  QueryUnderstandingResult,
} from '../../types/conversation';
import type { LifeItem, LifeSearchHit } from '../../types/life';
import type { Article, StructuredAnswer, TableRecord } from '../../types/regulation';
import { VERIFIED_DEPARTMENT_NOTICES, type VerifiedDepartmentNotice } from '../personal/noticeEngine';

export interface SelectedEvidenceBundle {
  primarySourceType: 'regulation' | 'life' | 'notice' | 'mixed' | 'none';
  selectedPrimaryArticle: Article | null;
  selectedSecondaryArticles: Article[];
  selectedLifeItems: LifeSearchHit[];
  selectedNotices: VerifiedDepartmentNotice[];
  evidenceUnits: EvidenceUnit[];
  sufficiency: EvidenceSufficiencyCheck;
}

function tokenizeSimple(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 || ['f', 'p', 'a', 'b', 'c', 'd', 'w'].includes(t));
}

function overlapScore(queryTokens: string[], text: string): number {
  if (queryTokens.length === 0) return 0;
  const lower = text.toLowerCase();
  let matched = 0;
  for (const t of queryTokens) {
    if (lower.includes(t)) matched++;
  }
  return matched / queryTokens.length;
}

function matchVerifiedNotices(query: string, understanding: QueryUnderstandingResult): VerifiedDepartmentNotice[] {
  const q = query.toLowerCase();
  const matched: VerifiedDepartmentNotice[] = [];

  for (const n of VERIFIED_DEPARTMENT_NOTICES) {
    if (
      n.id === 'notice-eee-english-exemption' &&
      /영어\s*(?:교과|과목)?\s*면제|공통교양\s*영어/.test(q)
    ) {
      matched.push(n);
    } else if (
      n.id === 'notice-eee-abeek-waiver' &&
      /공학인증\s*포기|공학교육인증\s*포기|abeek\s*포기/i.test(q)
    ) {
      matched.push(n);
    } else if (
      understanding.requiredTools.includes('getApplicableNotices') &&
      overlapScore(tokenizeSimple(understanding.normalizedQuery), `${n.title} ${n.summary}`) >= 0.4
    ) {
      matched.push(n);
    }
  }
  return matched;
}

/**
 * Extracts fine-grained paragraph, table-row, life-item, and notice EvidenceUnits from Top-K candidates,
 * arbitrates primary source (separating raw search rank from final answer evidence),
 * and evaluates EvidenceSufficiencyCheck per requested fact.
 */
export function selectFineGrainedEvidence(params: {
  understanding: QueryUnderstandingResult;
  rawAnswer: StructuredAnswer;
  articleMap: Map<string, Article>;
  tableMap: Map<string, TableRecord>;
  allLifeItems?: LifeItem[];
}): SelectedEvidenceBundle {
  const { understanding, rawAnswer, articleMap, tableMap, allLifeItems = [] } = params;
  const queryTokens = tokenizeSimple(understanding.normalizedQuery);
  const units: EvidenceUnit[] = [];

  // 1. Collect candidate articles from rawAnswer (primary + secondary + top hits)
  const candidateArticles: Article[] = [];
  const seenArt = new Set<string>();
  const pushArt = (a: Article | null | undefined) => {
    if (a && a.status === 'active' && !seenArt.has(a.id)) {
      seenArt.add(a.id);
      candidateArticles.push(a);
    }
  };
  pushArt(rawAnswer.primaryArticle);
  for (const s of rawAnswer.secondaryArticles) pushArt(s);
  for (const h of rawAnswer.hits.slice(0, 6)) pushArt(articleMap.get(h.articleId));

  // 2. Match verified department notices
  const matchedNotices = matchVerifiedNotices(understanding.originalQuery, understanding);
  for (const n of matchedNotices) {
    const noticeText = `${n.title}. ${n.summary} 제출경로: ${n.submissionPath}. 기간: ${n.deadlineLabel}. 주의: ${n.caveats.join(' ')} 제외: ${n.exclusions.join(' ')}`;
    units.push({
      id: `NOTICE:${n.id}`,
      kind: 'notice',
      sourceLabel: `${n.department} 공지 (${n.shortTitle})`,
      noticeId: n.id,
      text: noticeText,
      relevanceScore: 0.95,
      matchedFacts: understanding.requestedFacts.slice(),
    });
  }

  // 3. Collect campus life items (and expand student_benefit catalog for general benefit inquiries)
  let selectedLifeItems: LifeSearchHit[] = [...(rawAnswer.lifeItems ?? [])];
  const isGeneralBenefitRequest =
    understanding.topics.includes('student_benefit') &&
    /학교\s*혜택|학생\s*혜택|나에게\s*해당|받을\s*수\s*있는\s*혜택/.test(understanding.originalQuery) &&
    !/엑셀|excel|ms\s*365|오피스|matlab|매트랩|spss/i.test(understanding.originalQuery);

  if (isGeneralBenefitRequest && allLifeItems.length > 0) {
    const benefitItems = allLifeItems
      .filter(
        (item) =>
          item.type === 'student_benefit' &&
          item.review_status === 'verified' &&
          !item.id.includes('ALUMNI')
      )
      .slice(0, 4)
      .map((item) => ({
        item,
        score: 18,
        lexicalScore: 18,
        semanticScore: 0,
      }));
    if (benefitItems.length > 0) {
      selectedLifeItems = benefitItems;
    }
  }

  for (const hit of selectedLifeItems) {
    const item = hit.item;
    const itemText = [
      item.title,
      item.summary,
      item.cost ? `비용: ${item.cost}` : '',
      item.conditions.length > 0 ? `대상/조건: ${item.conditions.join('; ')}` : '',
      item.exceptions.length > 0 ? `제외/주의: ${item.exceptions.join('; ')}` : '',
      item.application_steps.length > 0 ? `신청경로: ${item.application_steps.join(' → ')}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    units.push({
      id: `LIFE:${item.id}`,
      kind: 'life_item',
      sourceLabel: `${item.title} (${item.department})`,
      lifeItemId: item.id,
      text: itemText,
      relevanceScore: Math.min(0.98, 0.55 + overlapScore(queryTokens, itemText) * 0.45),
      matchedFacts: [],
    });
  }

  // 4. Score candidate articles & extract paragraph + table_row units
  const scoredArticles: Array<{ article: Article; directAnswerScore: number }> = [];

  for (let idx = 0; idx < candidateArticles.length; idx++) {
    const art = candidateArticles[idx];
    const baseRankScore = Math.max(0.2, 0.85 - idx * 0.14);
    const fullText = `${art.article_title} ${art.summary} ${art.conditions.join(' ')} ${art.exceptions.join(' ')} ${art.display_text}`;
    let directScore =
      baseRankScore * 0.65 +
      overlapScore(queryTokens, fullText) * 0.35 +
      (art.id === rawAnswer.primaryArticle?.id ? 0.12 : 0);

    // Check if article directly addresses explicit constraints (e.g., 졸업유예 + 재수강 -> Art. 7 explicitly states 유예자 불가)
    if (understanding.explicitConstraints.some((c) => c.includes('졸업유예'))) {
      if (
        understanding.topics.includes('retake') &&
        /재수강/.test(art.article_title) &&
        /유예/.test(fullText)
      ) {
        directScore += 0.45;
      }
      if (
        understanding.topics.includes('credit_waiver') &&
        /학점\s*포기/.test(art.article_title) &&
        /유예/.test(fullText)
      ) {
        directScore += 0.45;
      }
    }

    // Check grade symbol constraint (A+ / C+ on retake)
    if (
      understanding.topics.includes('retake') &&
      /재수강/.test(art.article_title) &&
      !/학기\s*재수강/.test(art.article_title)
    ) {
      if (understanding.explicitConstraints.some((c) => /A\+|C\+/.test(c))) {
        directScore += 0.35;
      }
    }

    scoredArticles.push({ article: art, directAnswerScore: directScore });

    // Extract individual paragraph units
    for (const para of art.paragraphs) {
      const pScore = overlapScore(queryTokens, para.text);
      if (pScore > 0 || idx === 0) {
        units.push({
          id: `${art.id}#para-${para.number}`,
          kind: 'paragraph',
          sourceLabel: `${art.regulation_name} ${art.article_number} 제${para.number}항`,
          articleId: art.id,
          paragraphNumber: para.number,
          text: para.text,
          relevanceScore: Math.min(0.95, directScore * 0.6 + pScore * 0.4),
          matchedFacts: [],
        });
      }
    }

    // Extract individual table_row units (crucial for Art. 12-2 질병/영수증!)
    for (const tid of art.tables) {
      const tbl = tableMap.get(tid);
      if (!tbl) continue;
      for (let rIdx = 0; rIdx < tbl.rows.length; rIdx++) {
        const row = tbl.rows[rIdx];
        const rowText = row
          .map((cell, cIdx) => (tbl.headers[cIdx] ? `${tbl.headers[cIdx]}: ${cell}` : cell))
          .join(' | ');
        let rowScore = overlapScore(queryTokens, rowText);

        // Boost disease/injury row when user mentions 아픔/질병/병원/영수증/진단서
        if (
          understanding.explicitConstraints.some((c) => c.includes('질병') || c.includes('영수증')) &&
          /질병|상해|진단서|영수증/.test(rowText)
        ) {
          rowScore = Math.max(rowScore, 0.94);
        }

        if (rowScore >= 0.2) {
          units.push({
            id: `${art.id}#table-${tid}-row-${rIdx}`,
            kind: 'table_row',
            sourceLabel: `${art.regulation_name} ${art.article_number} 표(${row[0]?.slice(0, 18) ?? rIdx + 1})`,
            articleId: art.id,
            tableId: tid,
            rowIndex: rIdx,
            text: rowText,
            relevanceScore: Math.min(0.98, rowScore),
            matchedFacts: [],
          });
        }
      }
    }
  }

  scoredArticles.sort((a, b) => b.directAnswerScore - a.directAnswerScore);

  // 5. Primary Source Arbitration (Regulation vs Life Item vs Notice)
  const topLife = selectedLifeItems[0] ?? null;
  const topArt = scoredArticles[0] ?? null;

  const isPureLifeDomain =
    understanding.topics.length > 0 &&
    understanding.topics.every((t) =>
      ['student_benefit', 'career', 'extracurricular', 'certificate'].includes(t)
    );

  const isLifeOverrideableType =
    topLife !== null &&
    ['student_benefit', 'career', 'extracurricular', 'campus_service', 'scholarship'].includes(
      topLife.item.type
    );

  const lifeDirectlyMatchesQuery =
    topLife !== null &&
    isLifeOverrideableType &&
    (isGeneralBenefitRequest ||
      topLife.item.keywords.some((k) => understanding.originalQuery.toLowerCase().includes(k.toLowerCase())) ||
      topLife.item.synonyms.some((s) => understanding.originalQuery.toLowerCase().includes(s.toLowerCase())) ||
      (understanding.topics.includes('student_benefit') && topLife.item.type === 'student_benefit'));

  let primarySourceType: SelectedEvidenceBundle['primarySourceType'] = 'none';
  let selectedPrimaryArticle: Article | null = null;
  let selectedSecondaryArticles: Article[] = [];

  if (matchedNotices.length > 0 && (!topArt || topArt.directAnswerScore < 0.65 || /영어\s*(?:교과|과목)?\s*면제|공학인증\s*포기/.test(understanding.originalQuery))) {
    primarySourceType = 'notice';
    // Keep regulation article ONLY if genuinely related (e.g., graduation Art. 47)
    if (topArt && topArt.directAnswerScore >= 0.65) {
      selectedPrimaryArticle = topArt.article;
      primarySourceType = 'mixed';
    }
  } else if (lifeDirectlyMatchesQuery && (isPureLifeDomain || !topArt || topArt.directAnswerScore < 0.72)) {
    // Drop irrelevant regulation articles (e.g. Art. 26 제적 on "학교에서 엑셀 무료", Art. 61 on "학교 혜택")
    primarySourceType = 'life';
    selectedPrimaryArticle = null;
    selectedSecondaryArticles = [];
  } else if (topArt && rawAnswer.isGrounded) {
    primarySourceType = selectedLifeItems.length > 0 ? 'mixed' : 'regulation';
    selectedPrimaryArticle = topArt.article;
    selectedSecondaryArticles = scoredArticles
      .slice(1, 3)
      .filter((s) => s.directAnswerScore >= 0.45)
      .map((s) => s.article);
  } else if (topLife) {
    primarySourceType = 'life';
  }

  // Filter out evidence units belonging to dropped irrelevant regulation articles
  const keptArticleIds = new Set(
    [selectedPrimaryArticle?.id, ...selectedSecondaryArticles.map((a) => a.id)].filter(Boolean)
  );
  const filteredUnits = units
    .filter((u) => !u.articleId || keptArticleIds.has(u.articleId))
    .sort((a, b) => b.relevanceScore - a.relevanceScore)
    .slice(0, 8);

  // 6. Evidence Sufficiency Check per requestedFact
  const factChecks: FactSupportItem[] = understanding.requestedFacts.map((fact) => {
    const matchingUnits = filteredUnits.filter((u) => {
      const t = u.text.toLowerCase();
      if (fact.includes('신청 기한')) return /이내|기한|기간|까지|\d+일/.test(t);
      if (fact.includes('신청 경로')) return /포털|교·강사|교강사|승인|제출|학과|클라우드|cloudlink|it4u/.test(t);
      if (fact.includes('증빙서류')) return /진단서|영수증|입원확인서|진료확인서|증빙|서류/.test(t);
      if (fact.includes('A+')) return /최대\s*a|a\s*이하|a0/.test(t);
      if (fact.includes('C+')) return /c\+\s*이하|c\+/.test(t);
      if (fact.includes('결석 F')) return /3분의\s*1|1\/3|과락|f|시험/.test(t);
      if (fact.includes('주 1회')) return /3분의\s*1|수업\s*시간|출석/.test(t);
      if (fact.includes('휴학생')) return /휴학생|휴학/.test(t);
      if (fact.includes('졸업유예자')) return /유예/.test(t);
      if (fact.includes('영어교과 면제')) return /pass|학점|면제/.test(t);
      if (fact.includes('혜택') || fact.includes('무료')) return /무료|지원|microsoft|matlab|spss|혜택/.test(t);
      return u.relevanceScore >= 0.35;
    });

    if (matchingUnits.length > 0) {
      const ids = matchingUnits.slice(0, 3).map((u) => u.id);
      // Mark 주 1회 수업 as partially_supported if exact course week count depends on syllabus
      if (fact.includes('주 1회')) {
        return {
          fact,
          status: 'partially_supported' as EvidenceSufficiencyStatus,
          evidenceUnitIds: ids,
          note: '학칙은 총 수업시간의 1/3 초과 기준을 정하며, 강좌별 총 수업횟수는 강의계획서 확인 필요',
        };
      }
      return {
        fact,
        status: 'supported' as EvidenceSufficiencyStatus,
        evidenceUnitIds: ids,
      };
    }

    return {
      fact,
      status: 'unsupported' as EvidenceSufficiencyStatus,
      evidenceUnitIds: [],
      note: '등록된 공식 규정·안내에서 해당 항목의 직접 근거를 확인하지 못함',
    };
  });

  const supportedFacts = factChecks
    .filter((f) => f.status === 'supported' || f.status === 'partially_supported')
    .map((f) => f.fact);
  const unsupportedFacts = factChecks
    .filter((f) => f.status === 'unsupported')
    .map((f) => f.fact);

  let overallStatus: EvidenceSufficiencyStatus = 'unsupported';
  if (factChecks.length > 0 && unsupportedFacts.length === 0) {
    overallStatus = factChecks.some((f) => f.status === 'partially_supported')
      ? 'partially_supported'
      : 'supported';
  } else if (supportedFacts.length > 0) {
    overallStatus = 'partially_supported';
  }

  // Bounded supplementary search suggestion if an unsupported fact might exist in another article/guide
  let needsSupplementarySearch = false;
  let supplementaryQuery: string | undefined;
  if (
    unsupportedFacts.length > 0 &&
    understanding.topics.includes('excused_absence') &&
    unsupportedFacts.some((f) => f.includes('신청 경로'))
  ) {
    needsSupplementarySearch = true;
    supplementaryQuery = '유고결석 출석인정 신청 방법 포털';
  } else if (
    unsupportedFacts.length > 0 &&
    understanding.topics.includes('retake') &&
    unsupportedFacts.some((f) => f.includes('졸업유예자'))
  ) {
    needsSupplementarySearch = true;
    supplementaryQuery = '동일과목 재수강 학사학위취득유예자 불가';
  }

  return {
    primarySourceType,
    selectedPrimaryArticle,
    selectedSecondaryArticles,
    selectedLifeItems,
    selectedNotices: matchedNotices,
    evidenceUnits: filteredUnits,
    sufficiency: {
      overallStatus,
      factChecks,
      supportedFacts,
      unsupportedFacts,
      needsSupplementarySearch,
      supplementaryQuery,
    },
  };
}
