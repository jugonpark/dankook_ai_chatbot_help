import type { CampusOption, LifeItem, UserRole } from '../../types/life';
import type {
  ConversationMeta,
  DialogueState,
} from '../../types/conversation';
import type { Article, AudienceScope, StructuredAnswer, TableRecord } from '../../types/regulation';
import { selectEvidenceForAnswer } from '../localLLM/evidenceSelector';
import { AgentOrchestrator } from '../agent/agentOrchestrator';
import { UNGROUNDED_MESSAGE } from '../responseBuilder';
import { selectFineGrainedEvidence } from '../retrieval/evidenceUnitSelector';
import { composeQuestionFocusedAnswer } from './answerComposer';
import { decideDialoguePolicy } from './dialoguePolicy';
import { ConversationMemoryStore } from './dialogueState';
import { extractEntities } from './entityExtractor';
import { classifyIntent } from './intentClassifier';
import { decomposeMultiQuestion } from './queryDecomposer';
import { rewriteContextualQuery } from './queryRewriter';
import { isReplyToPendingClarification, understandQuery } from './queryUnderstanding';
import {
  buildClarificationAnswer,
  buildComparisonAnswer,
  buildGratitudeAnswer,
  buildGreetingAnswer,
  buildSourceAnswer,
  buildToolAnswer,
  matchComparisonSpec,
  tailorFollowUpCoreAnswer,
} from './responseTemplates';
import { checkMissingSlots } from './slotManager';
import { runGpaCalculationTool } from './toolRouter';
import { inferTopicFromArticle, resolveTopic } from './topicTracker';

export type RetrievalDelegate = (
  query: string,
  effectiveScope: AudienceScope,
  options: { role?: UserRole; campus?: CampusOption }
) => Promise<StructuredAnswer>;

export interface TurnInput {
  conversationId: string;
  query: string;
  scope: AudienceScope;
  role?: UserRole;
  campus?: CampusOption;
  grade?: number | null;
  admissionYear?: number | null;
}

export class ConversationEngine {
  private memory = new ConversationMemoryStore();
  private articleMap: Map<string, Article>;
  private tableMap: Map<string, TableRecord>;
  private allLifeItems: LifeItem[];
  private agentOrchestrator: AgentOrchestrator;

  constructor(
    articleMap: Map<string, Article>,
    tableMap: Map<string, TableRecord> = new Map(),
    allLifeItems: LifeItem[] = []
  ) {
    this.articleMap = articleMap;
    this.tableMap = tableMap;
    this.allLifeItems = allLifeItems;
    this.agentOrchestrator = new AgentOrchestrator(articleMap);
  }

  public getState(conversationId: string): DialogueState | undefined {
    return this.memory.getOrCreate(conversationId);
  }

  public resetConversation(conversationId: string): void {
    this.memory.reset(conversationId);
    this.agentOrchestrator.resetSession(conversationId);
  }

  public clearAll(): void {
    this.memory.clearAll();
    this.agentOrchestrator.clearAll();
  }

  public async processTurn(
    input: TurnInput,
    retrieve: RetrievalDelegate
  ): Promise<StructuredAnswer> {
    const t0 = performance.now();
    const state = this.memory.getOrCreate(input.conversationId, {
      studentType: input.scope,
      userRole: input.role,
      campus: input.campus,
      grade: input.grade,
      admissionYear: input.admissionYear,
    });

    const query = input.query.trim();
    const entities = extractEntities(query);
    const topicRes = resolveTopic(query, state, entities);
    const intent = classifyIntent(
      query,
      state,
      entities,
      topicRes.mentionedTopics,
      topicRes.topicSwitched
    );

    // Determine effective audience scope:
    // Latest explicit studentType in utterance overrides previous turn & default scope!
    let effectiveScope: AudienceScope = input.scope;
    if (entities.studentType) {
      effectiveScope = entities.studentType;
    } else if (
      state.pendingClarification &&
      /대학원|석사|박사/.test(query)
    ) {
      effectiveScope = 'graduate';
    } else if (
      state.pendingClarification &&
      /학부|학사/.test(query)
    ) {
      effectiveScope = 'undergraduate';
    } else if (
      state.turnCount > 0 &&
      !topicRes.topicSwitched &&
      state.studentType !== 'all' &&
      input.scope === 'all'
    ) {
      effectiveScope = state.studentType;
    }

    // Phase 6: Check if this turn is a multi-step Agent goal or pending Agent slot reply
    const agentAnswer = await this.agentOrchestrator.tryHandleTurn({
      conversationId: input.conversationId,
      query,
      scope: effectiveScope,
      entities,
      retrieve,
    });
    if (agentAnswer) {
      const nextTurn = state.turnCount + 1;
      state.turnCount = nextTurn;
      state.studentType = effectiveScope;
      state.previousQuery = query;
      state.lastAnswerSummary = agentAnswer.coreAnswer;
      if (agentAnswer.primaryArticle) {
        state.lastRetrievedArticles = [
          agentAnswer.primaryArticle,
          ...agentAnswer.secondaryArticles,
        ];
      }
      state.dialogueHistory = [
        ...state.dialogueHistory.slice(-11),
        {
          turn: nextTurn,
          userQuery: query,
          rewrittenQuery: query,
          intent,
          topic: state.activeTopic,
          policyAction: 'RUN_TOOL',
          primaryArticleId: agentAnswer.primaryArticle?.id ?? null,
        },
      ];
      this.memory.save(state);
      return {
        ...agentAnswer,
        conversationMeta: {
          ...(agentAnswer.conversationMeta ?? {}),
          conversationId: input.conversationId,
          turnCount: nextTurn,
          intent: intent === 'unknown' ? 'calculation' : intent,
          topic: topicRes.activeTopic ?? state.activeTopic,
          previousTopic: state.previousTopic,
          topicSwitched: topicRes.topicSwitched,
          originalQuery: query,
          rewrittenQuery: query,
          wasRewritten: false,
          policyAction: 'RUN_TOOL',
          extractedEntities: entities,
        },
      };
    }

    // If user moved to a brand-new non-agent question while Agent was awaiting input, clear stale Agent plan
    if (topicRes.topicSwitched) {
      this.agentOrchestrator.resetSession(input.conversationId);
    }

    // Clear stale pendingClarification if the user asked a clearly new question instead of answering it
    if (
      state.pendingClarification &&
      !isReplyToPendingClarification(query, state, topicRes.mentionedTopics, entities)
    ) {
      state.pendingClarification = null;
    }

    // Conversational RAG 2.0: Query Understanding (intent, requestedAnswer, requestedFacts, constraints, contextRelation)
    const understanding = understandQuery({
      query,
      state,
      intent,
      activeTopic: topicRes.activeTopic,
      mentionedTopics: topicRes.mentionedTopics,
      topicSwitched: topicRes.topicSwitched,
      entities,
    });

    // If a standalone query is genuinely underspecified (missing target subject), ask a concise clarification
    if (understanding.needsClarification && understanding.clarificationQuestion) {
      const nextTurn = state.turnCount + 1;
      state.turnCount = nextTurn;
      state.previousQuery = query;
      state.lastAnswerSummary = understanding.clarificationQuestion;
      state.dialogueHistory = [
        ...state.dialogueHistory.slice(-11),
        {
          turn: nextTurn,
          userQuery: query,
          rewrittenQuery: query,
          intent,
          topic: null,
          policyAction: 'CLARIFY_SLOT',
          primaryArticleId: null,
        },
      ];
      this.memory.save(state);
      return {
        query,
        scope: effectiveScope,
        mode: 'lexical-only',
        confidence: 'medium',
        latencyMs: Math.max(1, Math.round(performance.now() - t0)),
        isGrounded: true,
        coreAnswer: understanding.clarificationQuestion,
        audienceLabel: '질문 확인 필요',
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
          '몇 번 결석하면 F를 받나요?',
          '아파서 결석했는데 공결은 어디서 언제까지 신청하나요?',
          '학교에서 엑셀 무료로 쓸 수 있나요?',
        ],
        officialSourceUrl: 'https://rule.dankook.ac.kr/',
        hits: [],
        conversationMeta: {
          conversationId: input.conversationId,
          turnCount: nextTurn,
          intent,
          topic: null,
          previousTopic: state.previousTopic,
          topicSwitched: false,
          originalQuery: query,
          rewrittenQuery: query,
          wasRewritten: false,
          policyAction: 'CLARIFY_SLOT',
          extractedEntities: entities,
          understanding,
        },
      };
    }

    // Rewrite query with contextual memory (or keep original on new topic)
    const rewrite = rewriteContextualQuery({
      query,
      state,
      intent,
      activeTopic: topicRes.activeTopic,
      topicSwitched: topicRes.topicSwitched,
      mentionedTopics: topicRes.mentionedTopics,
      entities,
    });

    // Check optional tools, comparisons, and slot filling
    const calculationResult =
      intent === 'calculation' ? runGpaCalculationTool(query, entities) : null;
    const comparisonTopics =
      topicRes.mentionedTopics.length >= 2
        ? topicRes.mentionedTopics
        : state.previousTopic && topicRes.activeTopic
          ? [state.previousTopic, topicRes.activeTopic]
          : topicRes.mentionedTopics;
    const comparisonSpec =
      intent === 'comparison'
        ? matchComparisonSpec(query, comparisonTopics)
        : null;
    const clarification =
      intent !== 'greeting' &&
      intent !== 'gratitude' &&
      intent !== 'out_of_scope' &&
      intent !== 'calculation' &&
      intent !== 'comparison' &&
      intent !== 'source_request'
        ? checkMissingSlots({
            query,
            scope: effectiveScope,
            state,
            activeTopic: topicRes.activeTopic,
            entities,
          })
        : null;

    const policyAction = decideDialoguePolicy({
      intent,
      state,
      clarification,
      calculationResult,
      hasComparisonMatch: comparisonSpec !== null,
      wasRewritten: rewrite.wasRewritten,
    });

    let answer: StructuredAnswer;
    let nextPending = state.pendingClarification;
    let quickReplies: string[] | undefined;
    let usedMultiQuestion = false;

    if (policyAction === 'GREET') {
      answer = buildGreetingAnswer(query, effectiveScope);
      nextPending = null;
    } else if (policyAction === 'THANK') {
      answer = buildGratitudeAnswer(query, effectiveScope);
      nextPending = null;
    } else if (policyAction === 'OUT_OF_SCOPE') {
      answer = {
        query,
        scope: effectiveScope,
        mode: 'lexical-only',
        confidence: 'none',
        latencyMs: 1,
        isGrounded: false,
        coreAnswer: UNGROUNDED_MESSAGE,
        audienceLabel: '검색 범위 외 질문',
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
          '등록된 문서는 단국대학교 학칙·시행세칙(학부·대학원) 4종 및 공식 학교 혜택·학사안내 정보입니다.',
          '기숙사 통금·셔틀버스·식당·도서관 좌석 등 실시간 캠퍼스 생활 정보는 학교 홈페이지 공지사항을 확인해 주세요.',
        ],
        suggestedQuestions: [
          'C+ 과목도 재수강할 수 있나요?',
          '무료 MS 365 설치 방법 알려줘',
        ],
        officialSourceUrl: 'https://rule.dankook.ac.kr/',
        hits: [],
      };
      nextPending = null;
    } else if (policyAction === 'CLARIFY_SLOT' && clarification) {
      answer = buildClarificationAnswer(query, effectiveScope, clarification);
      nextPending = clarification;
      quickReplies = clarification.options.map((o) => o.label);
    } else if (policyAction === 'RUN_TOOL' && calculationResult) {
      answer = buildToolAnswer(
        query,
        effectiveScope,
        calculationResult,
        this.articleMap.get('DKU-2-1-2-ARTICLE-12')
      );
      nextPending = null;
    } else if (policyAction === 'COMPARE_SYSTEMS' && comparisonSpec) {
      answer = buildComparisonAnswer(query, effectiveScope, comparisonSpec, this.articleMap);
      nextPending = null;
    } else if (policyAction === 'SHOW_SOURCE') {
      answer = buildSourceAnswer(query, effectiveScope, state);
      nextPending = null;
    } else {
      // SEARCH_RETRIEVAL or FOLLOW_UP_CONTEXT -> delegate to Hybrid Search Engine
      const isFollowUpTurn =
        policyAction === 'FOLLOW_UP_CONTEXT' && !topicRes.topicSwitched && state.turnCount > 0;
      const decomposed =
        !isFollowUpTurn && intent !== 'comparison'
          ? decomposeMultiQuestion(rewrite.rewrittenQuery)
          : { originalQuery: rewrite.rewrittenQuery, isDecomposed: false, subQueries: [rewrite.rewrittenQuery] };

      let rawAnswer: StructuredAnswer;
      if (decomposed.isDecomposed && decomposed.subQueries.length >= 2) {
        usedMultiQuestion = true;
        const [ans1, ans2] = await Promise.all([
          retrieve(decomposed.subQueries[0], effectiveScope, {
            role: input.role,
            campus: entities.campus ?? input.campus,
          }),
          retrieve(decomposed.subQueries[1], effectiveScope, {
            role: input.role,
            campus: entities.campus ?? input.campus,
          }),
        ]);

        const primary = ans1.primaryArticle ?? ans2.primaryArticle;
        const secMap = new Map<string, Article>();
        for (const candidate of [
          ans2.primaryArticle,
          ...ans1.secondaryArticles,
          ...ans2.secondaryArticles,
        ]) {
          if (candidate && candidate.id !== primary?.id && !secMap.has(candidate.id)) {
            secMap.set(candidate.id, candidate);
          }
        }
        const mergedSecondaries = [...secMap.values()].slice(0, 2);

        const hitMap = new Map<string, (typeof ans1.hits)[number]>();
        for (const h of [...ans1.hits, ...ans2.hits]) {
          const prev = hitMap.get(h.articleId);
          if (!prev || h.score > prev.score) hitMap.set(h.articleId, h);
        }

        const lifeMap = new Map<string, NonNullable<StructuredAnswer['lifeItems']>[number]>();
        for (const li of [
          ...(ans1.lifeItems ?? []).slice(0, 1),
          ...(ans2.lifeItems ?? []).slice(0, 1),
          ...(ans1.lifeItems ?? []).slice(1),
          ...(ans2.lifeItems ?? []).slice(1),
        ]) {
          if (!lifeMap.has(li.item.id)) lifeMap.set(li.item.id, li);
        }
        const mergedLifeItems = [...lifeMap.values()].slice(0, 3);

        const distinctArticleAnswer =
          ans1.primaryArticle &&
          ans2.primaryArticle &&
          ans1.primaryArticle.id !== ans2.primaryArticle.id;
        const distinctLifeAnswer =
          (ans1.lifeItems?.[0]?.item.id ?? null) !== (ans2.lifeItems?.[0]?.item.id ?? null) &&
          Boolean(ans1.lifeItems?.[0]) &&
          Boolean(ans2.lifeItems?.[0]);

        const mergedCore =
          distinctArticleAnswer || distinctLifeAnswer
            ? `① ${ans1.coreAnswer}\n② ${ans2.coreAnswer}`
            : ans1.isGrounded
              ? ans1.coreAnswer
              : ans2.coreAnswer;

        rawAnswer = {
          ...(ans1.isGrounded ? ans1 : ans2),
          query,
          isGrounded: ans1.isGrounded || ans2.isGrounded,
          primaryArticle: primary,
          secondaryArticles: mergedSecondaries,
          hits: [...hitMap.values()].sort((a, b) => b.score - a.score).slice(0, 8),
          lifeItems: mergedLifeItems.length > 0 ? mergedLifeItems : undefined,
          coreAnswer: mergedCore,
          conditions: [
            ...new Set([...ans1.conditions.slice(0, 2), ...ans2.conditions.slice(0, 2)]),
          ].slice(0, 4),
          exceptions: [
            ...new Set([...ans1.exceptions.slice(0, 2), ...ans2.exceptions.slice(0, 2)]),
          ].slice(0, 4),
        };
      } else {
        const searchQuery =
          rewrite.wasRewritten
            ? rewrite.rewrittenQuery
            : understanding.normalizedQuery || rewrite.rewrittenQuery;
        rawAnswer = await retrieve(searchQuery, effectiveScope, {
          role: input.role,
          campus: entities.campus ?? input.campus,
        });
      }

      answer = tailorFollowUpCoreAnswer(
        { ...rawAnswer, query },
        intent,
        entities,
        isFollowUpTurn
      );

      // Final-semester grade improvement advice ("막학기 성적 올리기") -> ensure both retake & credit_waiver are available
      if (/막학기/.test(query) && /성적|평점|학점/.test(query)) {
        const retakeArt = this.articleMap.get('DKU-2-1-2-ARTICLE-7');
        const waiverArt = this.articleMap.get('DKU-2-1-2-ARTICLE-7-3');
        if (retakeArt && waiverArt) {
          answer = {
            ...answer,
            isGrounded: true,
            primaryArticle: retakeArt,
            secondaryArticles: [waiverArt],
            coreAnswer:
              '마지막 학기 재학생이라면 C+ 이하 과목을 한 학기 최대 6학점까지 재수강(최고 A 이하, 학칙 시행세칙 제7조)하거나, 4개 학기 이상 이수 재학생 기준 졸업 시까지 총 6학점 이내 학점포기(W 처리·평점 제외, 제7조의3)를 함께 검토해 볼 수 있어요. 다만 학점포기는 취득학점도 차감되므로 졸업요구학점 충족 여부를 먼저 확인해야 해요.',
            conditions: [...retakeArt.conditions.slice(0, 2), ...waiverArt.conditions.slice(0, 2)],
            exceptions: [
              '학사학위취득유예 상태가 되면 재수강과 학점포기 모두 불가하므로 졸업사정 전(재학 중)에 진행해야 함',
              '의과·치과·약학대학 학생은 학점포기 불가',
            ],
            revisionDate: retakeArt.revision_date,
            effectiveDate: retakeArt.effective_date,
          };
        }
      }

      nextPending = null;
    }

    // Apply EvidenceSelector to prune irrelevant secondary articles, unrelated life items, and duplicate follow-ups
    // Apply Fine-Grained Evidence Selection, Bounded Supplementary Search (max 1), and Question-Focused Answer Composer
    let selectedEvidenceUnits: ConversationMeta['evidenceUnits'];
    let evidenceSufficiency: ConversationMeta['evidenceSufficiency'];

    if (
      policyAction === 'SEARCH_RETRIEVAL' ||
      policyAction === 'FOLLOW_UP_CONTEXT' ||
      policyAction === 'COMPARE_SYSTEMS'
    ) {
      const recentQueries = state.dialogueHistory.map((h) => h.userQuery);

      if (policyAction !== 'COMPARE_SYSTEMS' && !usedMultiQuestion) {
        let fineEvidence = selectFineGrainedEvidence({
          understanding,
          rawAnswer: answer,
          articleMap: this.articleMap,
          tableMap: this.tableMap,
          allLifeItems: this.allLifeItems,
        });

        // Bounded supplementary search (max 1) when an explicit requested fact is missing from initial Top-K
        if (fineEvidence.sufficiency.needsSupplementarySearch && fineEvidence.sufficiency.supplementaryQuery) {
          const suppAns = await retrieve(fineEvidence.sufficiency.supplementaryQuery, effectiveScope, {
            role: input.role,
            campus: entities.campus ?? input.campus,
          });
          const mergedAnswer: StructuredAnswer = {
            ...answer,
            secondaryArticles: [
              ...answer.secondaryArticles,
              ...(suppAns.primaryArticle && suppAns.primaryArticle.id !== answer.primaryArticle?.id
                ? [suppAns.primaryArticle]
                : []),
            ],
            lifeItems: [
              ...(answer.lifeItems ?? []),
              ...(suppAns.lifeItems ?? []).filter(
                (sl) => !(answer.lifeItems ?? []).some((al) => al.item.id === sl.item.id)
              ),
            ],
          };
          fineEvidence = selectFineGrainedEvidence({
            understanding,
            rawAnswer: mergedAnswer,
            articleMap: this.articleMap,
            tableMap: this.tableMap,
            allLifeItems: this.allLifeItems,
          });
        }

        selectedEvidenceUnits = fineEvidence.evidenceUnits;
        evidenceSufficiency = fineEvidence.sufficiency;

        const composed = composeQuestionFocusedAnswer({
          understanding,
          evidence: fineEvidence,
          baseAnswer: answer,
        });

        answer = {
          ...answer,
          isGrounded: composed.isGrounded,
          coreAnswer: composed.coreAnswer,
          conditions: composed.conditions,
          exceptions: composed.exceptions,
          additionalNotes: composed.additionalNotes,
          suggestedQuestions: composed.suggestedQuestions,
          audienceLabel: composed.audienceLabel ?? answer.audienceLabel,
          primaryArticle: fineEvidence.selectedPrimaryArticle,
          secondaryArticles: fineEvidence.selectedSecondaryArticles,
          lifeItems:
            fineEvidence.selectedLifeItems.length > 0
              ? fineEvidence.selectedLifeItems
              : answer.lifeItems,
          tables: fineEvidence.selectedPrimaryArticle
            ? answer.tables
            : [],
        };
      }

      const selected = selectEvidenceForAnswer({
        answer,
        activeTopic: topicRes.activeTopic ?? inferTopicFromArticle(answer.primaryArticle),
        recentUserQueries: recentQueries,
        preserveMultiQuestionSecondary: usedMultiQuestion,
      });
      answer = {
        ...answer,
        secondaryArticles: answer.primaryArticle ? selected.selectedArticles.slice(1) : [],
        lifeItems:
          answer.primaryArticle === null && (answer.lifeItems?.length ?? 0) > 0
            ? answer.lifeItems
            : selected.filteredLifeItems,
        suggestedQuestions: selected.filteredFollowUps,
      };
    }

    // Update DialogueState cleanly for next turn
    const inferredTopic =
      topicRes.activeTopic ??
      inferTopicFromArticle(answer.primaryArticle) ??
      (policyAction === 'OUT_OF_SCOPE' || policyAction === 'GREET' || policyAction === 'THANK'
        ? state.activeTopic
        : null);

    const nextTurn = state.turnCount + 1;
    state.previousTopic = topicRes.topicSwitched ? state.activeTopic : state.previousTopic;
    if (policyAction !== 'GREET' && policyAction !== 'THANK' && policyAction !== 'OUT_OF_SCOPE') {
      state.activeTopic = inferredTopic;
    }
    state.activeIntent = intent;
    state.studentType = effectiveScope;
    state.extractedEntities = topicRes.topicSwitched
      ? entities
      : { ...state.extractedEntities, ...entities };
    if (entities.studentType) state.activeSlots.studentType = entities.studentType;
    if (entities.degreeType) state.activeSlots.degreeType = entities.degreeType;
    if (entities.collegeOrDept) state.activeSlots.collegeOrDept = entities.collegeOrDept;
    state.missingSlots = nextPending ? [nextPending.slotName] : [];
    state.previousQuery = query;
    state.rewrittenQuery = rewrite.rewrittenQuery;
    if (answer.primaryArticle) {
      state.lastRetrievedArticles = [answer.primaryArticle, ...answer.secondaryArticles];
    }
    if (answer.lifeItems && answer.lifeItems.length > 0) {
      state.lastLifeItemIds = answer.lifeItems.map((l) => l.item.id);
    }
    state.lastAnswerSummary = answer.coreAnswer;
    state.pendingClarification = nextPending;
    state.turnCount = nextTurn;
    state.dialogueHistory = [
      ...state.dialogueHistory.slice(-11),
      {
        turn: nextTurn,
        userQuery: query,
        rewrittenQuery: rewrite.rewrittenQuery,
        intent,
        topic: state.activeTopic,
        policyAction,
        primaryArticleId: answer.primaryArticle?.id ?? null,
      },
    ];
    this.memory.save(state);

    const latencyMs = Math.max(1, Math.round(performance.now() - t0));
    const meta: ConversationMeta = {
      conversationId: input.conversationId,
      turnCount: nextTurn,
      intent,
      topic: state.activeTopic,
      previousTopic: state.previousTopic,
      topicSwitched: topicRes.topicSwitched,
      originalQuery: query,
      rewrittenQuery: rewrite.rewrittenQuery,
      wasRewritten: rewrite.wasRewritten,
      policyAction,
      extractedEntities: entities,
      quickReplies,
      comparisonTable: comparisonSpec?.table,
      calculationResult: calculationResult ?? undefined,
      understanding,
      evidenceUnits: selectedEvidenceUnits,
      evidenceSufficiency,
    };

    return {
      ...answer,
      latencyMs,
      conversationMeta: meta,
    };
  }
}
