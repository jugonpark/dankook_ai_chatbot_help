import type {
  CalculationResultData,
  ComparisonTableData,
  ConversationIntent,
  ConversationTopic,
  DialogueState,
  ExtractedEntities,
  PendingClarification,
} from '../../types/conversation';
import type { Article, AudienceScope, StructuredAnswer } from '../../types/regulation';

const OFFICIAL_URL = 'https://rule.dankook.ac.kr/';

export interface ComparisonSpec {
  key: string;
  summary: string;
  table: ComparisonTableData;
  articleIds: string[];
  followUps: string[];
}

/** Grounded official comparisons strictly verified against the 2026 DKU PDFs. */
export function matchComparisonSpec(
  query: string,
  mentionedTopics: ConversationTopic[]
): ComparisonSpec | null {
  const has = (t: ConversationTopic) => mentionedTopics.includes(t);

  if (
    (has('retake') && has('credit_waiver')) ||
    (/재수강/.test(query) && /학점\s*포기/.test(query))
  ) {
    return {
      key: 'retake_vs_waiver',
      summary:
        '동일과목 재수강(제7조)은 C+ 이하 과목을 다시 수강해 기존 성적을 새 성적(최대 A)으로 대체하는 제도이고, 학점포기(제7조의3)는 4개 학기 이상 이수 재학생이 총 6학점 이내에서 과목을 W 처리해 평점과 취득학점에서 모두 제외하는 제도입니다.',
      table: {
        title: '동일과목 재수강 vs 학점포기 비교 (학칙 시행세칙)',
        headers: ['구분', '동일과목 재수강 (제7조)', '학점포기 (제7조의3)'],
        rows: [
          ['대상 자격', 'C+ 이하 취득 과목 (유예자 불가)', '4개 학기 이상 이수 재학생 (의·치·약·유예자 불가)'],
          ['학점 제한', '한 학기 최대 6학점 (횟수 제한 없음)', '졸업 시까지 총 6학점 이내'],
          ['성적 처리', '최고 A(4.0) 이하 평가, 기존 성적 삭제', 'W(Withdraw) 표기, 평점평균 미반영'],
          ['취득학점 영향', '재이수로 학점 유지', '포기한 학점만큼 총 취득학점 차감'],
        ],
      },
      articleIds: ['DKU-2-1-2-ARTICLE-7', 'DKU-2-1-2-ARTICLE-7-3'],
      followUps: [
        '졸업유예 중에도 학점포기가 되나요?',
        '재수강하면 최대 몇 등급까지 받을 수 있나요?',
      ],
    };
  }

  if (
    (has('leave_of_absence') && has('graduation_deferral')) ||
    (/휴학/.test(query) && /(?:졸업\s*유예|학사학위취득유예)/.test(query))
  ) {
    return {
      key: 'leave_vs_deferral',
      summary:
        '휴학(제15조)은 재학 중 학업을 일시 중단하는 제도(학부 일반휴학 총 3년·4회 이내)이며, 학사학위취득유예(제53조의2)는 졸업요건을 모두 충족한 뒤 학위 취득을 최대 4개 학기까지 연기하는 제도입니다.',
      table: {
        title: '휴학 vs 학사학위취득유예 비교 (학부 기준)',
        headers: ['구분', '일반휴학 (시행세칙 제15조)', '학사학위취득유예 (시행세칙 제53조의2)'],
        rows: [
          ['적용 시점', '졸업요건 미충족 재학 중', '졸업요건 모두 충족 후'],
          ['기간 한도', '1회 2학기, 총 3년·4회 이내', '1회 1학기, 재신청으로 총 4개 학기 이내'],
          ['재수강/학점포기', '복학 후 규정 범위 내 가능', '유예자는 재수강·학점포기 모두 불가'],
          ['등록금', '개강 전 신청 시 미납 휴학 가능', '추가 수강학점에 따라 제10조제2항 기준 부과'],
        ],
      },
      articleIds: ['DKU-2-1-2-ARTICLE-15', 'DKU-2-1-2-ARTICLE-53-2'],
      followUps: [
        '졸업유예 신청 방법을 알려주세요',
        '창업휴학이나 육아휴학도 휴학 횟수에 포함되나요?',
      ],
    };
  }

  if (/졸업/.test(query) && /수료/.test(query)) {
    return {
      key: 'graduation_vs_completion',
      summary:
        '졸업은 요구학점과 졸업논문·졸업인증 등 모든 요건을 충족해 학위를 수여받는 것이고, 수료는 소정 학점은 이수했으나 논문 등 일부 학위수여 요건이 남아 학위가 미수여된 상태입니다.',
      table: {
        title: '졸업 vs 수료 vs 학사학위취득유예 비교',
        headers: ['구분', '핵심 차이', '학위 수여'],
        rows: [
          ['졸업', '졸업요구학점 + 졸업논문·인증 모두 충족', '학위 수여 (졸업생)'],
          ['수료', '소정 학점 이수, 논문·인증 등 일부 미충족', '학위 미수여 (수료생)'],
          ['학사학위취득유예', '졸업요건 모두 충족 후 본인 신청으로 연기 (최대 4학기)', '유예 종료 후 졸업사정'],
        ],
      },
      articleIds: ['DKU-2-1-1-ARTICLE-47', 'DKU-2-1-2-ARTICLE-53-2'],
      followUps: [
        '학부 졸업 기본 요구학점은 몇 학점인가요?',
        '졸업유예는 최대 몇 학기까지 가능한가요?',
      ],
    };
  }

  if (
    (/석사/.test(query) && /박사/.test(query)) ||
    (/석사/.test(query) && /통합/.test(query))
  ) {
    return {
      key: 'master_vs_doctor',
      summary:
        '일반대학원 기준 이수학점은 석사 33학점(연구지도 9학점 포함), 박사 45학점(연구지도 9학점 포함), 석·박사 통합과정 78학점(연구지도 18학점 포함)이며, 휴학 횟수는 석사 2회, 박사·통합과정 3회입니다.',
      table: {
        title: '일반대학원 석사 vs 박사 vs 통합과정 비교',
        headers: ['구분', '석사학위과정', '박사학위과정', '석·박사 통합과정'],
        rows: [
          ['필수 취득학점 (시행세칙 제6조)', '33학점 (연구지도 9 포함)', '45학점 (연구지도 9 포함)', '78학점 (연구지도 18 포함)'],
          ['논문대체(연구논문)', '39학점 (연구지도 9 포함)', '해당 없음', '해당 없음'],
          ['최대 휴학 횟수 (대학원 학칙 제17조)', '2회 (2학기)', '3회 (3학기)', '3회 (3학기)'],
        ],
      },
      articleIds: ['DKU-2-1-4-ARTICLE-6', 'DKU-2-1-3-ARTICLE-17'],
      followUps: [
        '대학원생이 군복무나 출산으로 휴학 횟수를 초과할 수 있나요?',
        '일반대학원 학기당 최대 취득학점은 몇 학점인가요?',
      ],
    };
  }

  return null;
}

export function buildGreetingAnswer(query: string, scope: AudienceScope): StructuredAnswer {
  const isBotIntro = /어떤\s*챗봇|누구|무슨\s*(?:챗봇|AI|서비스)|뭐\s*하는/.test(query);
  return {
    query,
    scope,
    mode: 'lexical-only',
    confidence: 'high',
    latencyMs: 1,
    isGrounded: true,
    coreAnswer: isBotIntro
      ? '단국대학교 공식 학칙·시행세칙과 학교 혜택, 졸업 준비, 학사행정 절차를 근거 조항과 함께 안내해 드리는 단국學칙 AI예요. 궁금한 내용을 편하게 물어보세요.'
      : '안녕하세요! 단국學칙 AI예요. 학칙부터 학교 혜택, 졸업 준비까지 궁금한 점을 편하게 물어보세요.',
    audienceLabel: '대화 안내',
    needsScopeClarification: false,
    conditions: [],
    exceptions: [],
    primaryArticle: null,
    secondaryArticles: [],
    relatedArticles: [],
    tables: [],
    revisionDate: null,
    effectiveDate: null,
    additionalNotes: [],
    suggestedQuestions: [
      'C+ 과목도 재수강할 수 있나요?',
      '학점포기 조건이 어떻게 되나요?',
      '졸업을 미루려면 어떻게 해야 하나요?',
    ],
    officialSourceUrl: OFFICIAL_URL,
    hits: [],
  };
}

export function buildGratitudeAnswer(query: string, scope: AudienceScope): StructuredAnswer {
  return {
    query,
    scope,
    mode: 'lexical-only',
    confidence: 'high',
    latencyMs: 1,
    isGrounded: true,
    coreAnswer:
      '도움이 되어 다행입니다! 추가로 궁금한 학칙이나 학교 혜택, 학점 계산이 있으면 언제든 물어보세요.',
    audienceLabel: '대화 안내',
    needsScopeClarification: false,
    conditions: [],
    exceptions: [],
    primaryArticle: null,
    secondaryArticles: [],
    relatedArticles: [],
    tables: [],
    revisionDate: null,
    effectiveDate: null,
    additionalNotes: [],
    suggestedQuestions: [
      '재수강과 학점포기 차이를 비교해줘',
      '무료 MS 365 설치 방법 알려줘',
    ],
    officialSourceUrl: OFFICIAL_URL,
    hits: [],
  };
}

export function buildClarificationAnswer(
  query: string,
  scope: AudienceScope,
  clarification: PendingClarification
): StructuredAnswer {
  return {
    query,
    scope,
    mode: 'lexical-only',
    confidence: 'medium',
    latencyMs: 1,
    isGrounded: true,
    coreAnswer: clarification.question,
    audienceLabel: '추가 조건 확인',
    needsScopeClarification: true,
    conditions: [],
    exceptions: [],
    primaryArticle: null,
    secondaryArticles: [],
    relatedArticles: [],
    tables: [],
    revisionDate: null,
    effectiveDate: null,
    additionalNotes: [
      '아래 선택지를 누르거나 직접 입력해 주시면 해당 과정 규정에 맞춰 정확히 안내해 드립니다.',
    ],
    suggestedQuestions: clarification.options.map((o) => o.label),
    officialSourceUrl: OFFICIAL_URL,
    hits: [],
  };
}

export function buildToolAnswer(
  query: string,
  scope: AudienceScope,
  calc: CalculationResultData,
  art12: Article | undefined
): StructuredAnswer {
  return {
    query,
    scope,
    mode: 'lexical-only',
    confidence: 'high',
    latencyMs: 1,
    isGrounded: true,
    coreAnswer: `${calc.headline}. ${calc.details[calc.details.length - 1] ?? ''}`.trim(),
    audienceLabel: '학점 계산기 실행 결과',
    needsScopeClarification: false,
    conditions: calc.details,
    exceptions: [],
    primaryArticle: art12 ?? null,
    secondaryArticles: [],
    relatedArticles: [],
    tables: [],
    revisionDate: art12?.revision_date ?? null,
    effectiveDate: art12?.effective_date ?? null,
    additionalNotes: [calc.formulaNote],
    suggestedQuestions: [
      'C+ 과목 재수강하면 평점이 어떻게 반영되나요?',
      '학점포기 조건도 알려줘',
    ],
    officialSourceUrl: OFFICIAL_URL,
    hits: [],
  };
}

export function buildSourceAnswer(
  query: string,
  scope: AudienceScope,
  state: DialogueState
): StructuredAnswer {
  const prev = state.lastRetrievedArticles[0];
  if (!prev) {
    const sources = state.lastAnswerSources ?? [];
    return {
      ...buildGreetingAnswer(query, scope),
      coreAnswer: sources.length
        ? `직전 답변의 공식 출처: ${sources.map(s => `${s.label} — ${s.url}`).join('\n')}`
        : '직전 답변에는 확인된 공식 출처가 없습니다. 확인할 제도나 서비스 이름을 알려주세요.',
      audienceLabel: '직전 답변 출처',
      officialSourceUrl: sources[0]?.url ?? OFFICIAL_URL,
      isGrounded: sources.length > 0,
      suggestedQuestions: [],
    };
  }
  return {
    query,
    scope,
    mode: 'lexical-only',
    confidence: 'high',
    latencyMs: 1,
    isGrounded: true,
    coreAnswer: `직전 답변의 공식 근거는 「${prev.regulation_name} (${prev.regulation_id})」 ${prev.article_number}(${prev.article_title})이며, 개정일은 ${prev.revision_date} (원문 p.${prev.source_locator.page_start})입니다. 아래 '조항 원문 펼치기'에서 전체 원문을 바로 확인하실 수 있습니다.${(state.lastAnswerSources ?? []).filter(s => s.kind !== 'regulation').map(s => `\n함께 사용한 출처: ${s.label} — ${s.url}`).join('')}`,
    audienceLabel: prev.audience === 'undergraduate' ? '학부 규정 원문 근거' : '대학원 규정 원문 근거',
    needsScopeClarification: false,
    conditions: prev.conditions,
    exceptions: prev.exceptions,
    primaryArticle: prev,
    secondaryArticles: state.lastRetrievedArticles.slice(1, 3),
    relatedArticles: [],
    tables: [],
    revisionDate: prev.revision_date,
    effectiveDate: prev.effective_date,
    additionalNotes: [],
    suggestedQuestions: prev.example_questions.slice(0, 3),
    officialSourceUrl: prev.source_url || OFFICIAL_URL,
    hits: [],
  };
}

export function buildComparisonAnswer(
  query: string,
  scope: AudienceScope,
  spec: ComparisonSpec,
  articleMap: Map<string, Article>
): StructuredAnswer {
  const arts = spec.articleIds
    .map((id) => articleMap.get(id))
    .filter((a): a is Article => Boolean(a));
  const primary = arts[0] ?? null;

  return {
    query,
    scope,
    mode: 'lexical-only',
    confidence: 'high',
    latencyMs: 2,
    isGrounded: true,
    coreAnswer: spec.summary,
    audienceLabel: primary?.audience === 'graduate' ? '대학원 규정 비교' : '학부 규정 비교',
    needsScopeClarification: false,
    conditions: [],
    exceptions: [],
    primaryArticle: primary,
    secondaryArticles: arts.slice(1),
    relatedArticles: [],
    tables: [],
    revisionDate: primary?.revision_date ?? null,
    effectiveDate: primary?.effective_date ?? null,
    additionalNotes: ['비교표의 모든 수치와 조건은 단국대학교 2026 공식 규정 원문을 근거로 정리했습니다.'],
    suggestedQuestions: spec.followUps,
    officialSourceUrl: OFFICIAL_URL,
    hits: [],
  };
}

/**
 * Sharpens follow-up answers so the bot responds directly to the user's specific
 * follow-up angle (quantity, exception, eligibility, deadline, degree change)
 * rather than repeating the exact same generic paragraph on every turn.
 */
export function tailorFollowUpCoreAnswer(
  baseAnswer: StructuredAnswer,
  intent: ConversationIntent,
  entities: ExtractedEntities,
  isFollowUpTurn: boolean
): StructuredAnswer {
  if (!isFollowUpTurn || !baseAnswer.isGrounded || !baseAnswer.primaryArticle) {
    return baseAnswer;
  }

  const art = baseAnswer.primaryArticle;

  // Direct A+ grade cap question while discussing retake ("A+ 받을 수 있어?")
  if (
    art.id === 'DKU-2-1-2-ARTICLE-7' &&
    (entities.courseGrade === 'A+' || /a\+/i.test(baseAnswer.query))
  ) {
    return {
      ...baseAnswer,
      coreAnswer:
        '아니요, 학칙 시행세칙 제7조 제3항에 따라 재수강 성적은 최대 A(4.0) 이하로만 평가돼요. 재수강 시 기존 취득 성적은 삭제되고 성적표에 A(Again)로 표기됩니다.',
    };
  }

  // Exception / Eligibility focus (e.g., "졸업유예 중에도 돼?", "의대생도 가능해?")
  if (intent === 'exception' || intent === 'eligibility') {
    if (entities.isGraduationDeferred && art.exceptions.some((e) => /유예/.test(e))) {
      const hit = art.exceptions.find((e) => /유예/.test(e))!;
      return {
        ...baseAnswer,
        coreAnswer: `아니요, ${hit} (${art.regulation_name} ${art.article_number} 근거).`,
      };
    }
    if (entities.collegeOrDept && art.exceptions.some((e) => e.includes(entities.collegeOrDept!.slice(0, 2)))) {
      const hit = art.exceptions.find((e) => e.includes(entities.collegeOrDept!.slice(0, 2)))!;
      return {
        ...baseAnswer,
        coreAnswer: `${art.regulation_name} ${art.article_number} 예외사항에 따르면, ${hit}.`,
      };
    }
    if (art.exceptions.length > 0 && intent === 'exception') {
      return {
        ...baseAnswer,
        coreAnswer: `${art.regulation_name} ${art.article_number}(${art.article_title})의 주요 예외 및 제한사항은 다음과 같습니다: ${art.exceptions.join(' / ')}`,
      };
    }
  }

  // Quantity / Limit focus (e.g., "그럼 몇 학점까지?", "박사는 몇 회?")
  if (intent === 'quantity' || (intent === 'follow_up' && entities.degreeType)) {
    if (entities.degreeType === 'doctor') {
      const docCond = art.conditions.find((c) => /박사/.test(c));
      if (docCond) {
        return {
          ...baseAnswer,
          coreAnswer: `박사학위과정 기준(${art.regulation_name} ${art.article_number}): ${docCond}.`,
        };
      }
    }
    if (entities.degreeType === 'combined') {
      const combCond = art.conditions.find((c) => /통합/.test(c));
      if (combCond) {
        return {
          ...baseAnswer,
          coreAnswer: `석·박사 통합과정 기준(${art.regulation_name} ${art.article_number}): ${combCond}.`,
        };
      }
    }
    const qtyCond = art.conditions.find((c) => /최대|이내|이상|학점|회|학기|년/.test(c));
    if (qtyCond) {
      return {
        ...baseAnswer,
        coreAnswer: `${art.regulation_name} ${art.article_number}(${art.article_title}) 기준: ${qtyCond}.`,
      };
    }
  }

  return baseAnswer;
}
