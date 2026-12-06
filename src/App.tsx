import { lazy, Suspense, useMemo, useRef, useState } from 'react';
import { Header } from './components/Layout/Header';
import { Sidebar, type ActiveTab } from './components/Layout/Sidebar';
import { FEATURE_FLAGS } from './config/featureFlags';
import { useChatSessions } from './hooks/useChatSessions';
import { useLocalLLM } from './hooks/useLocalLLM';
import { usePersonalAcademic } from './hooks/usePersonalAcademic';
import { useRuleSearch } from './hooks/useRuleSearch';
import { useUserProfile } from './hooks/useUserProfile';
import { ChatPage } from './pages/ChatPage';
import type { UserProfile } from './types/life';
import type { Article, AudienceScope, ChatMessage } from './types/regulation';
import { getCompletedConversationHistory } from './services/conversation/contextMemory';

// Code-split secondary pages & modals so initial load only downloads Chatbot-First core
const AISettingsModal = lazy(() =>
  import('./components/AISettings/AISettingsModal').then((m) => ({ default: m.AISettingsModal }))
);
const BrowserEvalLabModal = lazy(() =>
  import('./components/AISettings/BrowserEvalLabModal').then((m) => ({
    default: m.BrowserEvalLabModal,
  }))
);
const SettingsModal = lazy(() =>
  import('./components/Profile/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const ArticleModal = lazy(() =>
  import('./components/Regulation/ArticleModal').then((m) => ({ default: m.ArticleModal }))
);
const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const CalendarPage = lazy(() =>
  import('./pages/CalendarPage').then((m) => ({ default: m.CalendarPage }))
);
const ExplorePage = lazy(() =>
  import('./pages/ExplorePage').then((m) => ({ default: m.ExplorePage }))
);
const FavoritesPage = lazy(() =>
  import('./pages/FavoritesPage').then((m) => ({ default: m.FavoritesPage }))
);
const GpaSimulatorPage = lazy(() =>
  import('./pages/GpaSimulatorPage').then((m) => ({ default: m.GpaSimulatorPage }))
);
const GraduationPage = lazy(() =>
  import('./pages/GraduationPage').then((m) => ({ default: m.GraduationPage }))
);
const LifeCatalogPage = lazy(() =>
  import('./pages/LifeCatalogPage').then((m) => ({ default: m.LifeCatalogPage }))
);
const MyDanitPage = lazy(() =>
  import('./pages/MyDanitPage').then((m) => ({ default: m.MyDanitPage }))
);
const RevisionsPage = lazy(() =>
  import('./pages/RevisionsPage').then((m) => ({ default: m.RevisionsPage }))
);

export default function App() {
  const {
    isReady,
    initError,
    manifest,
    regulations,
    articles,
    tables,
    lifeItems,
    recentAddenda,
    modelProgress,
    search,
    resetConversation,
    cancelSearch,
    retryLoadModel,
    recordRecentArticle,
  } = useRuleSearch();

  const { profile, updateProfile, favoriteIds, toggleFavorite } = useUserProfile();
  const {
    sessions,
    activeSession,
    activeSessionId,
    startNewChat,
    selectSession,
    appendMessages,
    deleteSession,
    togglePinSession,
    renameSession,
    clearAllSessions,
  } = useChatSessions();

  const [activeTab, setActiveTab] = useState<ActiveTab>('chat');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [evalLabOpen, setEvalLabOpen] = useState(false);

  const {
    aiMode,
    capability: webgpuCapability,
    progress: llmProgress,
    enableModeWithConsent,
    unloadModel,
    clearModelCache,
    cancelGeneration,
    understandQueryBeforeRetrieval,
    enhanceAnswer,
  } = useLocalLLM();

  const personal = usePersonalAcademic();

  // Monotonic request token prevents stale LLM/search responses from leaking across new chats or mode switches
  const requestTokenRef = useRef(0);
  const explicitScopeRef = useRef(false);

  const [scope, setScope] = useState<AudienceScope>(
    profile.role === 'graduate' ? 'graduate' : 'undergraduate'
  );
  const [isSearching, setIsSearching] = useState(false);
  const [modalArticle, setModalArticle] = useState<Article | null>(null);

  const articleMap = useMemo(() => new Map(articles.map((a) => [a.id, a])), [articles]);
  const allArticleIds = useMemo(() => new Set(articles.map((a) => a.id)), [articles]);
  const currentMessages = activeSession?.messages ?? [];

  const handleUpdateProfile = (patch: Partial<UserProfile>) => {
    if (patch.role || patch.campus) handleCancelSearch();
    if (patch.role) explicitScopeRef.current = true;
    updateProfile(patch);
    if (patch.role === 'graduate') setScope('graduate');
    else if (patch.role && patch.role !== 'alumni') setScope('undergraduate');
  };

  const handleOpenArticle = (article: Article) => {
    setModalArticle(article);
    recordRecentArticle(article.id);
  };

  const handleSend = async (query: string, overrideScope?: AudienceScope) => {
    const activeScope = overrideScope ?? scope;
    const scopeOverride = overrideScope !== undefined || explicitScopeRef.current;
    explicitScopeRef.current = false;
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: query,
      timestamp: Date.now(),
      scope: activeScope,
    };

    const sessionIdAfterUser = appendMessages(activeSessionId, [userMsg]);
    const myToken = ++requestTokenRef.current;
    setIsSearching(true);

    try {
      // Personal Academic Manager: handle NL grade registration/update/delete & personal read queries
      const personalAnswer = await personal.tryHandlePersonalChatTurn(
        sessionIdAfterUser,
        query,
        activeScope
      );
      if (personalAnswer) {
        if (requestTokenRef.current !== myToken) return;
        const botMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: personalAnswer.coreAnswer,
          timestamp: Date.now(),
          scope: activeScope,
          answer: personalAnswer,
        };
        appendMessages(sessionIdAfterUser, [botMsg]);
        return;
      }

      const completedMessages = getCompletedConversationHistory(currentMessages);
      const recentUserQueries = completedMessages
        .filter((m) => m.role === 'user')
        .map((m) => m.text);

      // P0-1: In Advanced AI mode, run Local LLM Query Understanding BEFORE retrieval (at most once)
      const preUnderstanding = await understandQueryBeforeRetrieval(query, completedMessages.slice(-12));
      if (requestTokenRef.current !== myToken) return;

      const phase4Answer = await search(query, activeScope, {
        conversationId: sessionIdAfterUser,
        role: profile.role,
        campus: profile.campus,
        preUnderstanding,
        history: completedMessages,
        scopeOverride,
      });
      if (requestTokenRef.current !== myToken) return;

      const finalAnswer = await enhanceAnswer(
        query,
        phase4Answer,
        allArticleIds,
        recentUserQueries,
        completedMessages.slice(-12)
      );
      if (requestTokenRef.current !== myToken) return;

      setScope(finalAnswer.conversationMeta?.persistentScope ?? finalAnswer.scope);

      if (finalAnswer.primaryArticle) {
        recordRecentArticle(finalAnswer.primaryArticle.id);
      }
      const botMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: finalAnswer.coreAnswer,
        timestamp: Date.now(),
        scope: activeScope,
        answer: finalAnswer,
      };
      appendMessages(sessionIdAfterUser, [botMsg]);
    } catch (err) {
      if (requestTokenRef.current !== myToken) return;
      const errMsg: ChatMessage = {
        id: `e-${Date.now()}`,
        role: 'assistant',
        text: `검색 중 오류가 발생했습니다: ${err instanceof Error ? err.message : String(err)}`,
        timestamp: Date.now(),
        scope: activeScope,
      };
      appendMessages(sessionIdAfterUser, [errMsg]);
    } finally {
      if (requestTokenRef.current === myToken) {
        setIsSearching(false);
      }
    }
  };

  const handleCancelSearch = (resetSessionMemory = false) => {
    requestTokenRef.current++;
    cancelGeneration();
    if (activeSessionId) {
      if (resetSessionMemory) {
        resetConversation(activeSessionId);
      } else {
        cancelSearch(activeSessionId, currentMessages);
      }
      personal.clearChatMutationSession(activeSessionId);
    }
    setIsSearching(false);
  };
  const handleScopeChange = (next: AudienceScope) => {
    handleCancelSearch(false);
    explicitScopeRef.current = true;
    setScope(next);
  };

  return (
    <div className="h-dvh-safe flex w-full overflow-hidden bg-[var(--bg)] text-[var(--text-primary)]">
      {/* Left Collapsible Sidebar (Desktop) + Slide-over Drawer (Mobile) */}
      <Sidebar
        activeTab={activeTab}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileMenuOpen}
        sessions={sessions}
        activeSessionId={activeSessionId}
        favoritesCount={favoriteIds.length}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onSelectTab={setActiveTab}
        onNewChat={() => {
          handleCancelSearch(true);
          startNewChat();
        }}
        onSelectSession={(id) => {
          handleCancelSearch(false);
          selectSession(id);
        }}
        onDeleteSession={(id) => {
          if (id === activeSessionId) handleCancelSearch(true);
          resetConversation(id);
          personal.clearChatMutationSession(id);
          deleteSession(id);
        }}
        onTogglePinSession={togglePinSession}
        onRenameSession={renameSession}
      />

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Header
          activeTab={activeTab}
          profile={profile}
          scope={scope}
          modelProgress={modelProgress}
          aiMode={aiMode}
          llmProgress={llmProgress}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenAISettings={() => setAiSettingsOpen(true)}
          onRetryModel={retryLoadModel}
        />

        {initError ? (
          <main className="mx-auto max-w-xl px-4 py-12">
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-[15px] text-rose-900">
              <p className="font-bold">지식 데이터를 불러오는 중 오류가 발생했습니다.</p>
              <p className="mt-1 text-[13px]">{initError}</p>
            </div>
          </main>
        ) : activeTab === 'chat' ? (
          <main className="flex flex-1 flex-col overflow-hidden">
            <ChatPage
              isReady={isReady}
              scope={scope}
              profile={profile}
              messages={currentMessages}
              isSearching={isSearching}
              modelProgress={modelProgress}
              articles={articles}
              lifeItems={lifeItems}
              favoriteIds={favoriteIds}
              personalSnapshot={personal.snapshot}
              personalSummary={personal.summary}
              isDemoMode={personal.isDemoMode}
              onEnterDemoMode={() => {
                handleCancelSearch();
                startNewChat();
                void personal.enterDemoMode();
              }}
              onExitDemoMode={() => {
                handleCancelSearch();
                startNewChat();
                void personal.exitDemoMode();
              }}
              onSetNoticeState={(noticeId, st) => void personal.setNoticeState(noticeId, st)}
              onToggleFavorite={toggleFavorite}
              onChangeScope={handleScopeChange}
              onSend={handleSend}
              onCancel={() => handleCancelSearch(false)}
              onOpenArticle={handleOpenArticle}
              onNavigateTab={setActiveTab}
              onOpenSettings={() => setSettingsOpen(true)}
              onConfirmPersonalMutation={async (mutationId) => {
                if (!activeSessionId) return false;
                try {
                  const res = await personal.confirmChatMutation(activeSessionId, scope, mutationId);
                  if (res) {
                    appendMessages(activeSessionId, [
                      {
                        id: `a-${Date.now()}`,
                        role: 'assistant',
                        text: res.coreAnswer,
                        timestamp: Date.now(),
                        scope,
                        answer: res,
                      },
                    ]);
                    return true;
                  }
                  return false;
                } catch (err) {
                  appendMessages(activeSessionId, [
                    {
                      id: `e-${Date.now()}`,
                      role: 'assistant',
                      text: `로컬 저장소 저장에 실패했습니다: ${err instanceof Error ? err.message : String(err)}. 기존 데이터는 변경되지 않았습니다.`,
                      timestamp: Date.now(),
                      scope,
                    },
                  ]);
                  return false;
                }
              }}
              onCancelPersonalMutation={(mutationId) => {
                if (!activeSessionId) return;
                const res = personal.cancelChatMutation(activeSessionId, scope, mutationId);
                if (res) {
                  appendMessages(activeSessionId, [
                    {
                      id: `a-${Date.now()}`,
                      role: 'assistant',
                      text: res.coreAnswer,
                      timestamp: Date.now(),
                      scope,
                      answer: res,
                    },
                  ]);
                }
              }}
            />
          </main>
        ) : (
          <main className="flex-1 overflow-y-auto">
            <Suspense
              fallback={
                <div className="flex h-40 items-center justify-center text-[14px] text-[#64748b]">
                  화면을 불러오는 중입니다…
                </div>
              }
            >
              {activeTab === 'mydanit' && (
                <MyDanitPage
                  snapshot={personal.snapshot}
                  summary={personal.summary}
                  storageError={personal.storageError}
                  onAddCourses={personal.addCourses}
                  onDeleteCourse={personal.deleteCourse}
                  onUpdateProfile={personal.updateProfile}
                  onAddTimetable={personal.addTimetableEntry}
                  onDeleteTimetable={personal.deleteTimetableEntry}
                  onAddTask={personal.addTask}
                  onToggleTask={personal.toggleTask}
                  onDeleteTask={personal.deleteTask}
                  onClearGrades={personal.clearGradesOnly}
                  onClearAll={personal.clearAllPersonalData}
                  onRestoreBackup={personal.restoreSnapshot}
                  articleMap={articleMap}
                  onOpenArticle={handleOpenArticle}
                  isDemoMode={personal.isDemoMode}
                  onSyncCampus={(campus) => updateProfile({ campus })}
                  onGoToChatWithPrompt={(prompt) => {
                    setActiveTab('chat');
                    void handleSend(prompt);
                  }}
                />
              )}

              {activeTab === 'benefits' && (
              <LifeCatalogPage
                title="학교 혜택 (무료 소프트웨어 · IT 서비스)"
                description="단국대학교 재학생·대학원생·졸업생이 이용할 수 있는 공식 소프트웨어 및 IT4U 혜택을 이용 자격과 졸업 후 유지 여부로 구분해 안내합니다."
                types={['student_benefit']}
                items={lifeItems}
                profile={profile}
                favoriteIds={favoriteIds}
                onToggleFavorite={toggleFavorite}
                articleMap={articleMap}
                onOpenArticle={handleOpenArticle}
              />
            )}

            {activeTab === 'graduation' && (
              <GraduationPage
                articleMap={articleMap}
                onOpenArticle={handleOpenArticle}
                personalSummary={personal.summary}
              />
            )}

            {activeTab === 'gpa' && (
              <GpaSimulatorPage
                articleMap={articleMap}
                onOpenArticle={handleOpenArticle}
                personalSnapshot={personal.snapshot}
                personalSummary={personal.summary}
              />
            )}

            {activeTab === 'guides' && (
              <LifeCatalogPage
                title="학사행정 신청 가이드"
                description="휴학·복학·전부(과)·다전공·학점포기·졸업유예·유고결석·증명서 발급의 신청 대상, 조건, 필요 서류, 절차 및 근거 학칙을 안내합니다."
                types={['academic_guide']}
                items={lifeItems}
                profile={profile}
                favoriteIds={favoriteIds}
                onToggleFavorite={toggleFavorite}
                articleMap={articleMap}
                onOpenArticle={handleOpenArticle}
              />
            )}

            {activeTab === 'scholarship' && (
              <LifeCatalogPage
                title="장학금 제도 안내"
                description="교내 성적우수·성적향상·근로·봉사·복지·DKU 마일리지 장학금 및 국가장학금 신청 절차를 안내합니다."
                types={['scholarship']}
                items={lifeItems}
                profile={profile}
                favoriteIds={favoriteIds}
                onToggleFavorite={toggleFavorite}
                articleMap={articleMap}
                onOpenArticle={handleOpenArticle}
              />
            )}

            {activeTab === 'career' && (
              <LifeCatalogPage
                title="취업 및 진로 지원"
                description="단국대학교 대학일자리플러스센터(job.dankook.ac.kr)의 1:1 진로·취업 컨설팅, 추천채용, 실전 취업 프로그램을 안내합니다."
                types={['career']}
                items={lifeItems}
                profile={profile}
                favoriteIds={favoriteIds}
                onToggleFavorite={toggleFavorite}
                articleMap={articleMap}
                onOpenArticle={handleOpenArticle}
              />
            )}

            {activeTab === 'extracurricular' && (
              <LifeCatalogPage
                title="비교과 프로그램 & DKU 마일리지"
                description="영웅스토리(Young熊 Story) 통합 비교과 플랫폼과 DKU 마일리지 적립·활용 안내입니다."
                types={['extracurricular']}
                items={lifeItems}
                profile={profile}
                favoriteIds={favoriteIds}
                onToggleFavorite={toggleFavorite}
                articleMap={articleMap}
                onOpenArticle={handleOpenArticle}
              />
            )}

            {activeTab === 'calendar' && (
              <CalendarPage items={lifeItems} campus={profile.campus} />
            )}

            {activeTab === 'services' && (
              <LifeCatalogPage
                title="교내 서비스"
                description="인터넷 증명발급(icert.dankook.ac.kr), 졸업자가진단 등 주요 교내 공식 서비스를 안내합니다."
                types={['campus_service', 'graduation']}
                items={lifeItems}
                profile={profile}
                favoriteIds={favoriteIds}
                onToggleFavorite={toggleFavorite}
                articleMap={articleMap}
                onOpenArticle={handleOpenArticle}
              />
            )}

            {activeTab === 'revisions' && <RevisionsPage addenda={recentAddenda} />}

            {activeTab === 'favorites' && (
              <FavoritesPage
                favoriteIds={favoriteIds}
                articles={articles}
                lifeItems={lifeItems}
                articleMap={articleMap}
                onToggleFavorite={toggleFavorite}
                onOpenArticle={handleOpenArticle}
              />
            )}

            {activeTab === 'explore' && (
              <ExplorePage
                regulations={regulations}
                articles={articles}
                onOpenArticle={handleOpenArticle}
              />
            )}

              {activeTab === 'about' && <AboutPage manifest={manifest} regulations={regulations} />}
            </Suspense>
          </main>
        )}
      </div>

      <Suspense fallback={null}>
        {settingsOpen && (
          <SettingsModal
            open={settingsOpen}
            profile={profile}
            scope={scope}
            sessionCount={sessions.length}
            onClose={() => setSettingsOpen(false)}
            onUpdateProfile={handleUpdateProfile}
            onChangeScope={handleScopeChange}
            onClearAllSessions={() => {
              handleCancelSearch();
              for (const session of sessions) { resetConversation(session.id); personal.clearChatMutationSession(session.id); }
              clearAllSessions();
            }}
          />
        )}

        {FEATURE_FLAGS.ENABLE_LOCAL_LLM && aiSettingsOpen && (
          <AISettingsModal
            open={aiSettingsOpen}
            aiMode={aiMode}
            capability={webgpuCapability}
            progress={llmProgress}
            onClose={() => setAiSettingsOpen(false)}
            onConfirmEnableMode={(mode) => {
              handleCancelSearch();
              enableModeWithConsent(mode);
            }}
            onUnloadModel={() => {handleCancelSearch(); unloadModel();}}
            onClearCache={(id) => {handleCancelSearch(); clearModelCache(id);}}
            onCancelGeneration={handleCancelSearch}
            onOpenEvalLab={
              FEATURE_FLAGS.ENABLE_BROWSER_EVAL_LAB ? () => setEvalLabOpen(true) : undefined
            }
          />
        )}

        {FEATURE_FLAGS.ENABLE_BROWSER_EVAL_LAB && evalLabOpen && (
          <BrowserEvalLabModal
            open={evalLabOpen}
            onClose={() => setEvalLabOpen(false)}
            aiMode={aiMode}
            llmProgress={llmProgress}
            onRunSingleQuery={async (query, evalScope) => {
              const t0 = performance.now();
              const phase4Answer = await search(query, evalScope, {
                conversationId: `eval-lab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                role: profile.role,
                campus: profile.campus,
              });
              const searchMs = Math.max(1, Math.round(performance.now() - t0));
              const t1 = performance.now();
              const finalAnswer = await enhanceAnswer(query, phase4Answer, allArticleIds, []);
              const llmMs =
                aiMode !== 'fast' && llmProgress.status === 'ready'
                  ? Math.max(1, Math.round(performance.now() - t1))
                  : 0;
              return { answer: finalAnswer, searchMs, llmMs };
            }}
          />
        )}

        {modalArticle && (
          <ArticleModal
            article={modalArticle}
            tables={tables}
            articleMap={articleMap}
            onClose={() => setModalArticle(null)}
            onSelectArticle={handleOpenArticle}
          />
        )}
      </Suspense>
    </div>
  );
}
