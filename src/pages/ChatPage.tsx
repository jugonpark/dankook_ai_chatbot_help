import { useEffect, useRef } from 'react';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import { AnswerCard } from '../components/Chat/AnswerCard';
import { ChatComposer } from '../components/Chat/ChatComposer';
import type { ActiveTab } from '../components/Layout/Sidebar';
import type { LifeItem, UserProfile, UserRole } from '../types/life';
import type {
  Article,
  AudienceScope,
  ChatMessage,
  ModelProgress,
} from '../types/regulation';

interface ChatPageProps {
  isReady: boolean;
  scope: AudienceScope;
  profile: UserProfile;
  messages: ChatMessage[];
  isSearching: boolean;
  modelProgress: ModelProgress;
  articles: Article[];
  lifeItems: LifeItem[];
  favoriteIds: string[];
  onToggleFavorite: (id: string) => void;
  onChangeScope: (scope: AudienceScope) => void;
  onSend: (query: string, overrideScope?: AudienceScope) => void;
  onOpenArticle: (article: Article) => void;
  onNavigateTab: (tab: ActiveTab) => void;
  onOpenSettings: () => void;
}

const ROLE_PROMPTS: Record<UserRole, Array<{ title: string; query: string }>> = {
  freshman: [
    { title: '학기당 최대 수강학점', query: '한 학기에 최대 몇 학점까지 수강할 수 있나요?' },
    { title: '결석 시 F 기준', query: '몇 번 결석하면 F를 받나요?' },
    { title: '무료 오피스 혜택', query: 'Microsoft 365 무료 오피스 어떻게 설치하나요?' },
    { title: '비교과 · 마일리지', query: '영웅스토리 비교과 프로그램과 마일리지는 뭔가요?' },
  ],
  enrolled: [
    { title: 'C+ 재수강 조건', query: 'C+ 과목도 재수강할 수 있나요?' },
    { title: '학점포기(성적 삭제)', query: '성적이 좋지 않은 과목을 삭제할 수 있나요?' },
    { title: '학사경고 · 제적 기준', query: '학사경고를 몇 번 받으면 제적되나요?' },
    { title: '공결(유고결석) 신청', query: '아파서 결석했는데 공결은 며칠 안에 신청해야 하나요?' },
  ],
  returning: [
    { title: '복학 신청 절차', query: '복학 신청은 어떻게 하나요?' },
    { title: '휴학 기간 · 횟수', query: '학부생 일반휴학은 최대 몇 년 몇 회까지 가능한가요?' },
    { title: '복학생 장학금 주의', query: '복학생 장학금 신청 시 주의할 점이 있나요?' },
    { title: 'C+ 재수강 조건', query: 'C+ 과목도 재수강할 수 있나요?' },
  ],
  graduating: [
    { title: '졸업유예 신청 방법', query: '졸업을 미루려면 어떻게 해야 하나요?' },
    { title: '학부 기본 졸업학점', query: '학부 졸업하려면 기본적으로 몇 학점을 취득해야 하나요?' },
    { title: '최종학기 취업 공결', query: '최종학기 취업으로 인한 유고결석 출석인정 신청 기한은?' },
    { title: '취업 지원 서비스', query: '대학일자리플러스센터 취업 지원 서비스 알려줘' },
  ],
  graduate: [
    { title: '석사 이수학점 기준', query: '석사과정은 몇 학점을 이수해야 하나요?' },
    { title: '대학원 휴학 횟수', query: '대학원생은 몇 학기까지 휴학할 수 있나요?' },
    { title: '대학원 학기당 학점', query: '일반대학원생은 한 학기에 최대 몇 학점까지 취득할 수 있나요?' },
    { title: '무료 MATLAB · SPSS', query: 'MATLAB이나 SPSS 통계 프로그램 무료로 쓸 수 있나요?' },
  ],
  alumni: [
    { title: '인터넷 증명발급', query: '인터넷 증명발급 비용과 방법이 어떻게 되나요?' },
    { title: '졸업 후 SW 이용', query: '졸업생도 IT4U 소프트웨어(MS 365)를 쓸 수 있나요?' },
    { title: '졸업생 취업 컨설팅', query: '졸업생도 대학일자리플러스센터 취업 상담을 받을 수 있나요?' },
    { title: '졸업생 맞춤정보', query: '졸업생 맞춤정보는 어디서 확인하나요?' },
  ],
};

export function ChatPage({
  isReady,
  scope,
  profile,
  messages,
  isSearching,
  modelProgress,
  articles,
  lifeItems,
  favoriteIds,
  onToggleFavorite,
  onChangeScope,
  onSend,
  onOpenArticle,
  onNavigateTab,
  onOpenSettings,
}: ChatPageProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const userScrolledUpRef = useRef(false);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    userScrolledUpRef.current = distanceFromBottom > 120;
  };

  useEffect(() => {
    // Only auto-scroll when user is near bottom (never force-scroll while reading earlier answers)
    if (!userScrolledUpRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, isSearching]);

  const hasMessages = messages.length > 0;

  if (!hasMessages) {
    /* ==================== CHATBOT-FIRST WELCOME SCREEN ==================== */
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-[760px] space-y-8">
          {/* Clean Centered Greeting */}
          <div className="flex flex-col items-center text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#102e60] text-white shadow-xs">
              <Sparkles className="h-6 w-6" />
            </div>
            <h1 className="text-[30px] leading-tight font-bold tracking-tight text-[#172033] sm:text-[36px]">
              단국생활, 무엇이 궁금한가요?
            </h1>
            <p className="mt-2.5 text-[16px] text-[#64748b]">
              학칙부터 학교 혜택, 졸업까지 한 번에 물어보세요.
            </p>
          </div>

          {/* Hero Chat Input (Highest visual priority) */}
          <div className="space-y-2.5">
            <ChatComposer
              isReady={isReady}
              isSearching={isSearching}
              scope={scope}
              profile={profile}
              articles={articles}
              lifeItems={lifeItems}
              onSubmit={(q) => onSend(q)}
              onOpenSettings={onOpenSettings}
              variant="hero"
            />
            <p className="text-center text-[13px] text-[#64748b]">
              {modelProgress.state === 'loading'
                ? `AI 의미 검색을 준비하는 중입니다 (${modelProgress.progress}%) · 지금 바로 키워드 검색으로 질문할 수 있습니다.`
                : modelProgress.state === 'error'
                  ? '현재 키워드 검색 모드로 동작 중입니다. 질문하시면 관련 공식 조항을 찾아드립니다.'
                  : '단국대학교 공식 학칙·시행세칙과 학교 안내를 바탕으로 브라우저에서 직접 검색합니다.'}
            </p>
          </div>

          {/* 4 Role-Tailored Recommended Question Cards */}
          <div className="grid gap-3 sm:grid-cols-2">
            {ROLE_PROMPTS[profile.role].map((item) => (
              <button
                key={item.query}
                type="button"
                disabled={!isReady}
                onClick={() => onSend(item.query)}
                className="group flex min-h-[76px] flex-col justify-between rounded-2xl border border-[#e2e8f0] bg-white p-4 text-left transition hover:border-[#2563eb] hover:bg-[#eef4ff]/40 disabled:opacity-50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-[#102e60]">{item.title}</span>
                  <ArrowUpRight className="h-4 w-4 text-[#94a3b8] transition group-hover:text-[#2563eb]" />
                </div>
                <p className="mt-1.5 text-[15px] leading-snug text-[#172033]">{item.query}</p>
              </button>
            ))}
          </div>

          {/* Subtle Contest / Privacy Footer Note */}
          <p className="text-center text-[12px] text-[#94a3b8]">
            2026 CTL Championship 학생공모전 프로젝트 · 로그인·개인정보 수집 없음 · 대화는 이
            브라우저에만 저장됩니다.
          </p>
        </div>
      </div>
    );
  }

  /* ==================== ACTIVE CONVERSATION VIEW ==================== */
  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Scrollable Message Stream */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 py-6 sm:px-6"
      >
        <div className="mx-auto max-w-[820px] space-y-8 pb-4">
          {messages.map((msg) =>
            msg.role === 'user' ? (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#102e60] px-4 py-3 text-[16px] leading-relaxed text-white sm:max-w-[75%]">
                  {msg.text}
                </div>
              </div>
            ) : (
              <div key={msg.id} className="flex items-start gap-3">
                <div
                  className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#102e60] text-white"
                  aria-hidden="true"
                >
                  <Sparkles className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  {msg.answer ? (
                    <AnswerCard
                      answer={msg.answer}
                      favoriteIds={favoriteIds}
                      onToggleFavorite={onToggleFavorite}
                      onOpenArticle={onOpenArticle}
                      onAskQuestion={(q) => {
                        userScrolledUpRef.current = false;
                        onSend(q);
                      }}
                      onSwitchScope={(newScope) => {
                        userScrolledUpRef.current = false;
                        onChangeScope(newScope);
                        onSend(msg.answer!.query, newScope);
                      }}
                      onNavigateTab={onNavigateTab}
                    />
                  ) : (
                    <p className="text-[16px] leading-[1.7] text-[#172033]">{msg.text}</p>
                  )}
                </div>
              </div>
            )
          )}

          {isSearching && (
            <div className="flex items-start gap-3" role="status" aria-live="polite">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#102e60] text-white">
                <Sparkles className="h-4 w-4 animate-pulse" />
              </div>
              <div className="rounded-2xl border border-[#e2e8f0] bg-white px-4 py-3 text-[15px] text-[#64748b]">
                공식 학칙과 학교 안내에서 근거를 검색하고 있습니다…
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Sticky Bottom Composer */}
      <div className="pb-safe shrink-0 border-t border-[#e2e8f0] bg-[#f5f7fa]/95 px-4 pt-3 backdrop-blur sm:px-6">
        <div className="mx-auto max-w-[820px]">
          <ChatComposer
            isReady={isReady}
            isSearching={isSearching}
            scope={scope}
            profile={profile}
            articles={articles}
            lifeItems={lifeItems}
            onSubmit={(q) => {
              userScrolledUpRef.current = false;
              onSend(q);
            }}
            onOpenSettings={onOpenSettings}
            variant="bottom"
            placeholder="후속 질문이나 새로운 주제를 입력해 주세요 (이전 대화 맥락을 반영해 검색합니다)"
          />
        </div>
      </div>
    </div>
  );
}
