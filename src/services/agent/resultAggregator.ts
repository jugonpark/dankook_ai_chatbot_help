import type {
  ActionPlanItem,
  AgentInteractiveCard,
  AgentMeta,
  AgentPlan,
  ToolExecutionRecord,
} from '../../types/agent';
import type { ComparisonTableData } from '../../types/conversation';
import type { LifeSearchHit } from '../../types/life';
import type { Article, AudienceScope, StructuredAnswer } from '../../types/regulation';

export interface AgentValidationReport {
  passed: boolean;
  reasons: string[];
}

export function validateAgentExecution(
  records: ToolExecutionRecord[],
  articleMap: Map<string, Article>
): AgentValidationReport {
  const reasons: string[] = [];
  const completed = records.filter((r) => r.status === 'completed');

  if (completed.length === 0) {
    reasons.push('성공적으로 완료된 도구가 없습니다.');
  }

  for (const r of records) {
    if (r.status === 'blocked') {
      reasons.push(`허용되지 않은 도구 호출 차단: ${r.toolId}`);
    }
    for (const eid of r.evidenceIds) {
      if (eid.startsWith('DKU-2-1-') && !articleMap.has(eid)) {
        reasons.push(`존재하지 않는 학칙 근거 ID: ${eid}`);
      }
    }
  }

  return { passed: reasons.length === 0, reasons };
}

export function aggregateAgentResults(params: {
  query: string;
  scope: AudienceScope;
  plan: AgentPlan;
  records: ToolExecutionRecord[];
  articleMap: Map<string, Article>;
  totalLatencyMs: number;
}): { answer: StructuredAnswer; validation: AgentValidationReport } {
  const { query, scope, plan, records, articleMap, totalLatencyMs } = params;
  const validation = validateAgentExecution(records, articleMap);

  const completed = records.filter((r) => r.status === 'completed');
  const failed = records.filter((r) => r.status === 'failed' || r.status === 'blocked');

  // Collect official articles, life items, comparison tables, assumptions, and action items
  const articleList: Article[] = [];
  const seenArticleIds = new Set<string>();
  const lifeHits: LifeSearchHit[] = [];
  const seenLifeIds = new Set<string>();
  const assumptions: string[] = [];
  const actionItems: ActionPlanItem[] = [];
  let comparisonTable: ComparisonTableData | undefined;
  let interactiveCard: AgentInteractiveCard | undefined;

  const pushArticle = (id: string) => {
    const a = articleMap.get(id);
    if (a && a.status === 'active' && !seenArticleIds.has(a.id)) {
      seenArticleIds.add(a.id);
      articleList.push(a);
    }
  };

  for (const rec of completed) {
    for (const eid of rec.evidenceIds) pushArticle(eid);
    for (const a of rec.assumptions ?? []) {
      if (!assumptions.includes(a)) assumptions.push(a);
    }

    const out = rec.output as { summary?: string; data?: Record<string, unknown> } | undefined;
    const data = out?.data;
    if (!data) continue;

    if (Array.isArray(data.lifeItems)) {
      for (const lh of data.lifeItems as LifeSearchHit[]) {
        if (!seenLifeIds.has(lh.item.id)) {
          seenLifeIds.add(lh.item.id);
          lifeHits.push(lh);
        }
      }
    }
    if (data.comparisonTable) {
      comparisonTable = data.comparisonTable as ComparisonTableData;
    }
    if (Array.isArray(data.actionItems)) {
      for (const item of data.actionItems as ActionPlanItem[]) {
        if (!actionItems.some((x) => x.id === item.id)) actionItems.push(item);
      }
    }
  }

  // Build Goal-Specific Interactive Card & Unified Core Conclusion
  let coreAnswer = '';

  if (plan.goal === 'target_gpa') {
    const calcRec = completed.find((r) => r.toolId === 'calculateTargetGPA');
    const calcOut = calcRec?.output as
      | { summary: string; data: { currentGpa: number; currentGpaCredits: number; targetGpa: number; remainingGpaCredits: number; requiredGpa: number; achievable: boolean } }
      | undefined;

    if (calcOut?.data) {
      const d = calcOut.data;
      coreAnswer = calcOut.summary;
      interactiveCard = {
        kind: 'gpa_analysis',
        title: '목표 평점 달성 가능성 분석',
        headline: d.achievable
          ? `남은 ${d.remainingGpaCredits}학점에서 평균 ${d.requiredGpa.toFixed(2)} 이상 필요`
          : `단순 신규 수강만으로는 달성 불가 (필요 평점 ${d.requiredGpa.toFixed(2)} > 4.50)`,
        metrics: [
          { label: '현재 평점 (반영 학점)', value: `${d.currentGpa.toFixed(2)} (${d.currentGpaCredits}학점)` },
          { label: '목표 누적 평점', value: `${d.targetGpa.toFixed(2)} / 4.50` },
          { label: '남은 평점 반영 학점', value: `${d.remainingGpaCredits}학점` },
          {
            label: '필요 평균 평점',
            value: d.achievable ? `${d.requiredGpa.toFixed(2)} (가능)` : `${d.requiredGpa.toFixed(2)} (초과)`,
            highlight: true,
          },
        ],
        assumptions,
        officialCaution:
          'P/F 과목은 평점 분모에서 제외되며, 재수강(최고 A 상한·학기 최대 6학점, 제7조) 및 학점포기(총 6학점·취득학점 차감, 제7조의3)는 별도 규정이 적용됩니다.',
      };
    }
  } else if (plan.goal === 'retake_vs_withdrawal') {
    const retakeRec = completed.find((r) => r.toolId === 'simulateRetake');
    const waiveRec = completed.find((r) => r.toolId === 'simulateWithdrawal');
    const rData = (retakeRec?.output as { summary?: string; data?: Record<string, unknown> } | undefined)?.data;
    const wData = (waiveRec?.output as { summary?: string; data?: Record<string, unknown> } | undefined)?.data;

    const parts: string[] = [];
    if (retakeRec?.output) parts.push((retakeRec.output as { summary: string }).summary);
    if (waiveRec?.output) parts.push((waiveRec.output as { summary: string }).summary);
    coreAnswer = parts.join(' ');

    if (rData && wData) {
      interactiveCard = {
        kind: 'retake_vs_withdrawal',
        title: '재수강 vs 학점포기 효과 비교 시뮬레이션',
        headline: `재수강 예상 ${Number(rData.afterGpa).toFixed(2)} (${Number(rData.deltaGpa) >= 0 ? '+' : ''}${Number(rData.deltaGpa).toFixed(2)}) vs 학점포기 예상 ${Number(wData.afterGpa).toFixed(2)} (${Number(wData.deltaGpa) >= 0 ? '+' : ''}${Number(wData.deltaGpa).toFixed(2)})`,
        metrics: [
          { label: '현재 평점', value: `${Number(rData.beforeGpa).toFixed(2)}` },
          {
            label: '재수강 후 (취득학점 유지)',
            value: `${Number(rData.afterGpa).toFixed(2)} (${Number(rData.deltaGpa) >= 0 ? '+' : ''}${Number(rData.deltaGpa).toFixed(2)})`,
            highlight: Number(rData.afterGpa) >= Number(wData.afterGpa),
          },
          {
            label: '학점포기 후 (취득학점 차감)',
            value: wData.eligible
              ? `${Number(wData.afterGpa).toFixed(2)} (${Number(wData.earnedCreditsDelta)}학점)`
              : '신청 불가 조건',
            highlight: Boolean(wData.eligible && Number(wData.afterGpa) > Number(rData.afterGpa)),
          },
        ],
        assumptions,
        officialCaution:
          '학점포기는 취득학점이 차감되어 졸업요구학점이 부족해질 수 있으며, 의·치·약대 및 학사학위취득유예자는 신청 불가합니다.',
      };
    }
  } else if (plan.goal === 'grad_and_career_prep' || plan.goal === 'graduate_degree_prep') {
    for (const lh of lifeHits.slice(0, 3)) {
      if (!actionItems.some((a) => a.title === lh.item.title)) {
        actionItems.push({
          id: `life-${lh.item.id}`,
          category: lh.item.type === 'career' ? 'career' : 'academic',
          title: lh.item.title,
          detail: lh.item.summary,
          officialUrl: lh.item.source_url,
          sourceRef: lh.item.department,
        });
      }
    }

    coreAnswer =
      plan.goal === 'graduate_degree_prep'
        ? '대학원 학위취득은 과정별 최소 취득학점(석사 24학점·박사 36학점·통합 60학점), 외국어·종합시험, 논문심사 요건을 순서대로 점검해야 합니다. 아래 체크리스트에서 항목별로 확인해 보세요.'
        : '졸업요건(포털 졸업자가진단·졸업논문/인증)과 취업 지원 서비스(취업진로센터·영웅스토리)를 함께 점검할 수 있도록 공식 근거 기반 행동 계획을 정리했어요. 학과·입학연도별 세부 기준은 포털에서 최종 확인해야 합니다.';

    interactiveCard = {
      kind: 'action_plan',
      title: plan.goal === 'graduate_degree_prep' ? '대학원 학위취득 준비 체크리스트' : '졸업·취업 통합 준비 체크리스트',
      headline: `총 ${actionItems.length}개 공식 근거 기반 점검 항목`,
      assumptions:
        assumptions.length > 0
          ? assumptions
          : ['학과 및 입학연도별 세부 졸업 기준은 단국대 포털 졸업자가진단에서 최종 확인해야 합니다.'],
      actionItems,
    };
  } else if (plan.goal === 'benefit_exploration' || plan.goal === 'scholarship_search') {
    const asksFreeSoftware =
      plan.goal === 'benefit_exploration' &&
      /(?:무료|소프트웨어|오피스|프로그램|sw)/i.test(query);
    const asksLeaveEligibility = /휴학생|휴학\s*중/.test(query);

    const filteredLifeHits = asksFreeSoftware
      ? lifeHits.filter(
          (lh) =>
            lh.item.type === 'student_benefit' &&
            !lh.item.id.includes('ALUMNI') &&
            Boolean(lh.item.cost && /무료/.test(lh.item.cost) && !/유료/.test(lh.item.cost))
        )
      : lifeHits;

    const effectiveLifeHits = filteredLifeHits.length > 0 ? filteredLifeHits : lifeHits;

    const items: ActionPlanItem[] = effectiveLifeHits.slice(0, 5).map((lh) => ({
      id: `item-${lh.item.id}`,
      category: lh.item.type === 'scholarship' ? 'scholarship' : 'benefit',
      title: lh.item.title,
      detail: lh.item.summary,
      officialUrl: lh.item.source_url,
      sourceRef: lh.item.department,
    }));

    if (plan.goal === 'scholarship_search') {
      coreAnswer = `공식 등록된 장학금 제도 후보 ${items.length}건을 찾았어요. 실제 신청 가능 여부와 선발 기준은 매 학기 단국대 포털 장학 공지에서 확인해야 합니다.`;
    } else if (asksFreeSoftware) {
      const leaveDetails = asksLeaveEligibility
        ? ' 휴학생 이용 조건은 제품별로 다릅니다: ' +
          effectiveLifeHits
            .slice(0, 5)
            .map((lh) => {
              const includesLeave =
                lh.item.conditions.some((c) => /휴학생/.test(c)) || /휴학생/.test(lh.item.summary);
              return includesLeave
                ? `${lh.item.title}(휴학생 포함)`
                : `${lh.item.title}(재학생 기준 기재, 휴학생 포함 여부는 ${lh.item.department} 확인 필요)`;
            })
            .join(', ') +
          '.'
        : '';
      coreAnswer = `단국대학교 학생이 무료로 이용할 수 있는 공식 소프트웨어 혜택 ${items.length}건을 정리했어요(유료 증명발급·졸업생 안내 제외).${leaveDetails}`;
    } else {
      coreAnswer = `단국대학교 학생이 무료로 이용할 수 있는 공식 혜택·교내 서비스 ${items.length}건을 정리했어요. 항목별 공식 안내 페이지에서 바로 신청·설치할 수 있습니다.`;
    }

    interactiveCard = {
      kind: 'benefits_summary',
      title:
        plan.goal === 'scholarship_search'
          ? '단국대학교 장학금 제도 후보'
          : asksFreeSoftware
            ? '무료 학생 소프트웨어 혜택'
            : '무료 학생 혜택 및 교내 서비스',
      headline: `공식 등록 정보 ${items.length}건 확인`,
      assumptions:
        plan.goal === 'scholarship_search'
          ? ['개별 소득분위·직전 학기 평점·신청 기간 충족 여부는 포털 장학 공지에서 확인해야 합니다.']
          : ['일부 소프트웨어(MS 365, MATLAB, SPSS 등)는 재학생 계정 기준이며 휴학생·졸업생 이용 범위는 제품별로 다릅니다.'],
      actionItems: items,
    };
  } else {
    coreAnswer = completed
      .map((r) => (r.output as { summary?: string } | undefined)?.summary)
      .filter(Boolean)
      .join(' ');
  }

  if (!coreAnswer) {
    coreAnswer = '요청하신 조건에 대한 공식 근거와 계산 결과를 확인했습니다.';
  }

  const primaryArticle = articleList[0] ?? null;
  const secondaryArticles = articleList.slice(1, 3);
  const conditions = primaryArticle ? primaryArticle.conditions.slice(0, 3) : [];
  const exceptions = primaryArticle ? primaryArticle.exceptions.slice(0, 3) : [];

  const agentMeta: AgentMeta = {
    usedAgent: true,
    goal: plan.goal,
    goalLabel: plan.goalLabel,
    plannerSource: plan.plannerSource,
    executionStatus: failed.length === records.length ? 'failed' : 'completed',
    executedSteps: records,
    interactiveCard,
    validationPassed: validation.passed,
    fallbackTriggered: !validation.passed,
    fallbackReason: validation.passed ? undefined : validation.reasons.join('; '),
    totalLatencyMs,
  };

  const answer: StructuredAnswer = {
    query,
    scope,
    mode: 'hybrid',
    confidence: validation.passed ? 'high' : 'low',
    latencyMs: totalLatencyMs,
    isGrounded: primaryArticle !== null || lifeHits.length > 0,
    coreAnswer,
    audienceLabel:
      scope === 'graduate'
        ? '대학원 규정 기준'
        : scope === 'undergraduate'
          ? '학부 규정 기준'
          : '학부·대학원 통합 안내',
    needsScopeClarification: false,
    conditions,
    exceptions,
    primaryArticle,
    secondaryArticles,
    relatedArticles: [],
    tables: [],
    revisionDate: primaryArticle?.revision_date ?? null,
    effectiveDate: primaryArticle?.effective_date ?? null,
    additionalNotes: [
      ...assumptions,
      ...(failed.length > 0
        ? [`일부 단계(${failed.map((f) => f.label).join(', ')})에서 오류가 발생해 성공한 공식 근거만 반영했습니다.`]
        : []),
    ],
    suggestedQuestions:
      plan.goal === 'target_gpa'
        ? ['재수강과 학점포기 중 어느 게 더 유리해?', '졸업유예 중에도 재수강할 수 있어?']
        : plan.goal === 'retake_vs_withdrawal'
          ? ['학점포기 신청 자격이 어떻게 돼?', '재수강 한 학기 최대 몇 학점이야?']
          : ['학교에서 무료로 쓸 수 있는 혜택 정리해줘', '졸업 준비 체크리스트 알려줘'],
    officialSourceUrl: primaryArticle?.source_url ?? 'https://rule.dankook.ac.kr/',
    hits: primaryArticle
      ? [
          {
            articleId: primaryArticle.id,
            score: 1,
            lexicalScore: 1,
            semanticScore: 0,
            exactMatch: false,
            matchedParagraph: null,
          },
        ]
      : [],
    lifeItems: lifeHits.length > 0 ? lifeHits.slice(0, 4) : undefined,
    conversationMeta: comparisonTable
      ? {
          conversationId: 'agent',
          turnCount: 1,
          intent: 'comparison',
          topic: null,
          previousTopic: null,
          topicSwitched: false,
          originalQuery: query,
          rewrittenQuery: query,
          wasRewritten: false,
          policyAction: 'RUN_TOOL',
          extractedEntities: {},
          comparisonTable,
        }
      : undefined,
    agentMeta,
  };

  return { answer, validation };
}
