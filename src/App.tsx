import { useMemo, useState } from 'react';
import { Header, type ActiveTab } from './components/Layout/Header';
import { ArticleModal } from './components/Regulation/ArticleModal';
import { useRuleSearch } from './hooks/useRuleSearch';
import { useUserProfile } from './hooks/useUserProfile';
import { AboutPage } from './pages/AboutPage';
import { CalendarPage } from './pages/CalendarPage';
import { ChatPage } from './pages/ChatPage';
import { ExplorePage } from './pages/ExplorePage';
import { GpaSimulatorPage } from './pages/GpaSimulatorPage';
import { GraduationPage } from './pages/GraduationPage';
import { LifeCatalogPage } from './pages/LifeCatalogPage';
import { RevisionsPage } from './pages/RevisionsPage';
import type { UserProfile } from './types/life';
import type { Article, AudienceScope, ChatMessage } from './types/regulation';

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
    recentArticleIds,
    search,
    retryLoadModel,
    recordRecentArticle,
  } = useRuleSearch();

  const { profile, updateProfile, favoriteIds, toggleFavorite } = useUserProfile();

  const [activeTab, setActiveTab] = useState<ActiveTab>('chat');
  const [scope, setScope] = useState<AudienceScope>(
    profile.role === 'graduate' ? 'graduate' : 'undergraduate'
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [modalArticle, setModalArticle] = useState<Article | null>(null);

  const articleMap = useMemo(() => new Map(articles.map((a) => [a.id, a])), [articles]);
  const recentArticles = useMemo(
    () =>
      recentArticleIds
        .map((id) => articleMap.get(id))
        .filter((a): a is Article => Boolean(a)),
    [recentArticleIds, articleMap]
  );

  const handleUpdateProfile = (patch: Partial<UserProfile>) => {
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
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: query,
      timestamp: Date.now(),
      scope: activeScope,
    };
    setMessages((prev) => [...prev, userMsg]);
    setIsSearching(true);

    try {
      const answer = await search(query, activeScope, {
        role: profile.role,
        campus: profile.campus,
      });
      if (answer.primaryArticle) {
        recordRecentArticle(answer.primaryArticle.id);
      }
      const botMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: answer.coreAnswer,
        timestamp: Date.now(),
        scope: activeScope,
        answer,
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      const errMsg: ChatMessage = {
        id: `e-${Date.now()}`,
        role: 'assistant',
        text: `검색 중 오류가 발생했습니다: ${err instanceof Error ? err.message : String(err)}`,
        timestamp: Date.now(),
        scope: activeScope,
      };
      setMessages((prev) => [...prev, errMsg]);
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Header
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        modelProgress={modelProgress}
        onRetryModel={retryLoadModel}
      />

      {initError ? (
        <main className="mx-auto max-w-xl px-4 py-12">
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900">
            <p className="font-bold">지식 데이터를 불러오는 중 오류가 발생했습니다.</p>
            <p className="mt-1 text-xs">{initError}</p>
          </div>
        </main>
      ) : (
        <main className="flex flex-1 flex-col">
          {activeTab === 'chat' && (
            <ChatPage
              isReady={isReady}
              scope={scope}
              onChangeScope={setScope}
              profile={profile}
              onUpdateProfile={handleUpdateProfile}
              messages={messages}
              isSearching={isSearching}
              onSend={handleSend}
              onClearChat={() => setMessages([])}
              manifest={manifest}
              regulations={regulations}
              recentArticles={recentArticles}
              onOpenArticle={handleOpenArticle}
              onNavigateTab={setActiveTab}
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
            <GraduationPage articleMap={articleMap} onOpenArticle={handleOpenArticle} />
          )}

          {activeTab === 'gpa' && (
            <GpaSimulatorPage articleMap={articleMap} onOpenArticle={handleOpenArticle} />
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

          {activeTab === 'explore' && (
            <ExplorePage
              regulations={regulations}
              articles={articles}
              onOpenArticle={handleOpenArticle}
            />
          )}

          {activeTab === 'about' && <AboutPage manifest={manifest} regulations={regulations} />}
        </main>
      )}

      <footer className="border-t border-slate-200 bg-white px-4 py-4 text-center text-[11px] text-slate-500">
        단국學칙 AI (DKU Rule Finder) Phase 2 · 2026 CTL Championship 학생공모전 출품작 · 외부 LLM API 미사용
      </footer>

      <ArticleModal
        article={modalArticle}
        tables={tables}
        articleMap={articleMap}
        onClose={() => setModalArticle(null)}
        onSelectArticle={handleOpenArticle}
      />
    </div>
  );
}
