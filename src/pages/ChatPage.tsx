import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  BookMarked,
  Calculator,
  ClipboardList,
  Clock,
  FileText,
  Gift,
  GraduationCap,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { AnswerCard } from '../components/Chat/AnswerCard';
import type { ActiveTab } from '../components/Layout/Header';
import { UserProfileBar } from '../components/Profile/UserProfileBar';
import { ScopeSelector } from '../components/Search/ScopeSelector';
import { USER_ROLE_LABELS, type UserProfile, type UserRole } from '../types/life';
import type {
  Article,
  AudienceScope,
  ChatMessage,
  Manifest,
  Regulation,
} from '../types/regulation';

interface ChatPageProps {
  isReady: boolean;
  scope: AudienceScope;
  onChangeScope: (scope: AudienceScope) => void;
  profile: UserProfile;
  onUpdateProfile: (patch: Partial<UserProfile>) => void;
  messages: ChatMessage[];
  isSearching: boolean;
  onSend: (query: string, overrideScope?: AudienceScope) => void;
  onClearChat: () => void;
  manifest: Manifest | null;
  regulations: Regulation[];
  recentArticles: Article[];
  onOpenArticle: (article: Article) => void;
  onNavigateTab: (tab: ActiveTab) => void;
}

const ROLE_RECOMMENDED_QUESTIONS: Record<UserRole, string[]> = {
  freshman: [
    '한 학기에 최대 몇 학점까지 수강할 수 있나요?',
    '몇 번 결석하면 F를 받나요?',
    'Microsoft 365 무료 오피스 어떻게 설치하나요?',
    '영웅스토리 비교과 프로그램과 마일리지는 뭔가요?',
  ],
  enrolled: [
    'C+ 과목도 재수강할 수 있나요?',
    '성적이 좋지 않은 과목을 삭제할 수 있나요?',
    '학사경고를 몇 번 받으면 제적되나요?',
    '아파서 결석했는데 공결은 며칠 안에 신청해야 하나요?',
  ],
  returning: [
    '복학 신청은 어떻게 하나요?',
    '학부생 일반휴학은 최대 몇 년 몇 회까지 가능한가요?',
    '복학생 장학금 신청 시 주의할 점이 있나요?',
    'C+ 과목도 재수강할 수 있나요?',
  ],
  graduating: [
    '졸업을 미루려면 어떻게 해야 하나요?',
    '학부 졸업하려면 기본적으로 몇 학점을 취득해야 하나요?',
    '최종학기 취업으로 인한 유고결석 출석인정 신청 기한은?',
    '대학일자리플러스센터 취업 지원 서비스 알려줘',
  ],
  graduate: [
    '석사과정은 몇 학점을 이수해야 하나요?',
    '대학원생은 몇 학기까지 휴학할 수 있나요?',
    '일반대학원생은 한 학기에 최대 몇 학점까지 취득할 수 있나요?',
    'MATLAB이나 SPSS 통계 프로그램 무료로 쓸 수 있나요?',
  ],
  alumni: [
    '인터넷 증명발급 비용과 방법이 어떻게 되나요?',
    '졸업생도 IT4U 소프트웨어(MS 365)를 쓸 수 있나요?',
    '졸업생도 대학일자리플러스센터 취업 상담을 받을 수 있나요?',
    '졸업생 맞춤정보는 어디서 확인하나요?',
  ],
};

export function ChatPage({
  isReady,
  scope,
  onChangeScope,
  profile,
  onUpdateProfile,
  messages,
  isSearching,
  onSend,
  onClearChat,
  manifest,
  regulations,
  recentArticles,
  onOpenArticle,
  onNavigateTab,
}: ChatPageProps) {
  const [input, setInput] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isSearching]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = input.trim();
    if (!q || !isReady || isSearching) return;
    setInput('');
    onSend(q);
  };

  const hasMessages = messages.length > 0;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-5">
      {!hasMessages ? (
        <div className="space-y-5">
          {/* Personalized User Profile Bar */}
          <UserProfileBar profile={profile} onChange={onUpdateProfile} />

          {/* Hero Unified Search */}
          <section className="rounded-3xl border border-blue-100 bg-gradient-to-br from-[#0a2a5e] via-[#10397c] to-[#14499b] p-6 text-white shadow-md sm:p-8">
            <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium text-blue-100">
              <Sparkles className="h-3.5 w-3.5" />
              외부 LLM API 없음 · 학칙 + 학교 혜택 + 학사안내 통합 AI 검색
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              {USER_ROLE_LABELS[profile.role]}을 위한 단국대 통합 AI 도우미
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-blue-100">
              공식 학칙·시행세칙({manifest?.counts.active_articles ?? 285}조)과 학교 혜택·학사행정
              가이드·장학·취업·비교과 정보를 한 번의 질문으로 찾아드립니다.
            </p>

            <div className="mt-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ScopeSelector scope={scope} onChange={onChangeScope} />
                {manifest && (
                  <span className="text-xs text-blue-200">
                    규정 기준일: {manifest.latest_revision_date}
                  </span>
                )}
              </div>

              <form onSubmit={handleSubmit} className="relative">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={!isReady}
                  placeholder={
                    isReady
                      ? '예: C+ 재수강 조건은? / 무료 MS 365 설치 방법 / 졸업유예 신청'
                      : '지식 데이터를 불러오는 중…'
                  }
                  className="w-full rounded-2xl border-0 bg-white py-3.5 pr-14 pl-4 text-sm text-slate-900 shadow-lg placeholder:text-slate-400 focus:ring-2 focus:ring-blue-300 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!isReady || !input.trim() || isSearching}
                  aria-label="질문 검색"
                  className="absolute top-1/2 right-2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-xl bg-[#0a2a5e] text-white transition hover:bg-[#14499b] disabled:bg-slate-300"
                >
                  <ArrowUp className="h-5 w-5" />
                </button>
              </form>
            </div>
          </section>

          {/* Phase 2 Quick Feature Shortcuts */}
          <section className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                tab: 'benefits' as ActiveTab,
                title: '학교 혜택 (MS 365·MATLAB)',
                desc: '무료 소프트웨어·IT4U 이용 자격',
                icon: Gift,
              },
              {
                tab: 'gpa' as ActiveTab,
                title: '학점 시뮬레이터',
                desc: '학칙 적용 재수강·학점포기·목표평점',
                icon: Calculator,
              },
              {
                tab: 'graduation' as ActiveTab,
                title: '졸업 준비 도우미',
                desc: '졸업·수료·유예 비교 & 체크리스트',
                icon: GraduationCap,
              },
              {
                tab: 'guides' as ActiveTab,
                title: '학사행정 신청 가이드',
                desc: '휴·복학·전과·공결·증명서 발급',
                icon: ClipboardList,
              },
            ].map(({ tab, title, desc, icon: Icon }) => (
              <button
                key={tab}
                type="button"
                onClick={() => onNavigateTab(tab)}
                className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-2xs transition hover:border-[#14499b] hover:bg-blue-50/30"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#0a2a5e]">
                  <Icon className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900">{title}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">{desc}</p>
                </div>
              </button>
            ))}
          </section>

          {/* Role-tailored Recommended Questions */}
          <section className="space-y-2.5">
            <h2 className="text-xs font-bold tracking-wide text-slate-500 uppercase">
              {USER_ROLE_LABELS[profile.role]} 맞춤 추천 질문
            </h2>
            <div className="grid gap-2 sm:grid-cols-2">
              {ROLE_RECOMMENDED_QUESTIONS[profile.role].map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={!isReady}
                  onClick={() => onSend(q)}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-sm font-medium text-slate-800 shadow-2xs transition hover:border-[#14499b] hover:bg-blue-50/40 hover:text-[#0a2a5e]"
                >
                  <span>{q}</span>
                  <ArrowUp className="h-4 w-4 shrink-0 rotate-45 text-slate-400" />
                </button>
              ))}
            </div>
          </section>

          {/* Recent Viewed Articles */}
          {recentArticles.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-slate-500 uppercase">
                <Clock className="h-3.5 w-3.5" />
                최근 확인한 조항
              </h2>
              <div className="flex flex-wrap gap-2">
                {recentArticles.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => onOpenArticle(art)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 hover:border-[#14499b] hover:text-[#0a2a5e]"
                  >
                    <span className="font-semibold text-[#0a2a5e]">{art.regulation_name}</span>{' '}
                    {art.article_number}({art.article_title})
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Registered 4 Regulations Summary */}
          <section className="space-y-2.5">
            <h2 className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-slate-500 uppercase">
              <BookMarked className="h-3.5 w-3.5" />
              등록된 공식 규정 ({regulations.length}종)
            </h2>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {regulations.map((reg) => (
                <div
                  key={reg.id}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-2xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#0a2a5e]">
                      ({reg.id}) {reg.regulation_name}
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                      {reg.audience === 'undergraduate' ? '학부' : '대학원'}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <FileText className="h-3 w-3" />
                      현행 {reg.active_article_count}조
                    </span>
                    <span>개정일 {reg.revision_date}</span>
                    {reg.managing_department && <span>{reg.managing_department}</span>}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : (
        /* Active Chat View */
        <div className="flex flex-1 flex-col">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5">
            <ScopeSelector scope={scope} onChange={onChangeScope} compact />
            <button
              type="button"
              onClick={onClearChat}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              새 대화
            </button>
          </div>

          <div className="flex-1 space-y-4 pb-6">
            {messages.map((msg) =>
              msg.role === 'user' ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#0a2a5e] px-4 py-2.5 text-sm font-medium text-white shadow-xs">
                    {msg.text}
                  </div>
                </div>
              ) : (
                <div key={msg.id} className="flex justify-start">
                  <div className="w-full">
                    {msg.answer ? (
                      <AnswerCard
                        answer={msg.answer}
                        onOpenArticle={onOpenArticle}
                        onAskQuestion={(q) => onSend(q)}
                        onSwitchScope={(newScope) => {
                          onChangeScope(newScope);
                          onSend(msg.answer!.query, newScope);
                        }}
                      />
                    ) : (
                      <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
                        {msg.text}
                      </div>
                    )}
                  </div>
                </div>
              )
            )}

            {isSearching && (
              <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500">
                <span className="h-2 w-2 animate-ping rounded-full bg-[#14499b]" />
                학칙과 학교 안내 정보를 함께 검색하는 중…
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          <form
            onSubmit={handleSubmit}
            className="sticky bottom-3 mt-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-lg"
          >
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={!isReady || isSearching}
                placeholder="학칙, 학교 혜택, 학사행정 절차를 자연어로 질문해 주세요…"
                className="flex-1 bg-transparent px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!isReady || !input.trim() || isSearching}
                aria-label="질문 전송"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0a2a5e] text-white transition hover:bg-[#14499b] disabled:bg-slate-300"
              >
                <ArrowUp className="h-5 w-5" />
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
