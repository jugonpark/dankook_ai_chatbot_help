import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUpRight,
  BookOpen,
  Briefcase,
  Calculator,
  CalendarCheck,
  Clock,
  Gift,
  GraduationCap,
} from 'lucide-react';
import { BrandMark, DanitWordmark } from '../components/Brand/BrandMark';
import { AnswerCard } from '../components/Chat/AnswerCard';
import { ChatComposer } from '../components/Chat/ChatComposer';
import type { ActiveTab } from '../components/Layout/Sidebar';
import {
  filterTimetableByActiveTerm,
  getNextClassToday,
  type PersonalAcademicSummary,
} from '../services/personal/academicMetrics';
import type { LifeItem, UserProfile, UserRole } from '../types/life';
import type { PersonalAcademicSnapshot } from '../types/personal';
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
  personalSnapshot?: PersonalAcademicSnapshot;
  personalSummary?: PersonalAcademicSummary;
  onToggleFavorite: (id: string) => void;
  onChangeScope: (scope: AudienceScope) => void;
  onSend: (query: string, overrideScope?: AudienceScope) => void;
  onCancel?: () => void;
  onOpenArticle: (article: Article) => void;
  onNavigateTab: (tab: ActiveTab) => void;
  onOpenSettings: () => void;
  onConfirmPersonalMutation?: (mutationId: string) => Promise<boolean> | void;
  onCancelPersonalMutation?: (mutationId: string) => void;
}

type PromptIconKind = 'rule' | 'calc' | 'benefit' | 'grad' | 'career' | 'admin';

const PROMPT_ICONS: Record<PromptIconKind, typeof BookOpen> = {
  rule: BookOpen,
  calc: Calculator,
  benefit: Gift,
  grad: GraduationCap,
  career: Briefcase,
  admin: CalendarCheck,
};

const ROLE_PROMPTS: Record<
  UserRole,
  Array<{ title: string; query: string; icon: PromptIconKind }>
> = {
  freshman: [
    { title: '학기당 최대 수강학점', query: '한 학기에 최대 몇 학점까지 수강할 수 있나요?', icon: 'rule' },
    { title: '결석 시 F 기준', query: '몇 번 결석하면 F를 받나요?', icon: 'admin' },
    { title: '무료 학생 혜택 탐색', query: '학교에서 무료로 이용 가능한 학생 혜택 전부 정리해줘', icon: 'benefit' },
    { title: '비교과 · 마일리지', query: '영웅스토리 비교과 프로그램과 마일리지는 뭔가요?', icon: 'career' },
  ],
  enrolled: [
    { title: '목표 평점 달성 계산', query: '현재 90학점에 평점 3.5인데 남은 30학점으로 목표 평점 3.8 가능할까?', icon: 'calc' },
    { title: '재수강 vs 학점포기 비교', query: '현재 90학점 평점 3.5인데 C+ 6학점 재수강이랑 학점포기 효과 비교해줘', icon: 'rule' },
    { title: '무료 학생 혜택 탐색', query: '학교에서 무료로 이용 가능한 학생 혜택 전부 정리해줘', icon: 'benefit' },
    { title: '공결(유고결석) 신청', query: '아파서 결석했는데 공결은 며칠 안에 신청해야 하나요?', icon: 'admin' },
  ],
  returning: [
    { title: '복학 신청 절차', query: '복학 신청은 어떻게 하나요?', icon: 'admin' },
    { title: '휴학 기간 · 횟수', query: '학부생 일반휴학은 최대 몇 년 몇 회까지 가능한가요?', icon: 'rule' },
    { title: '장학금 후보 탐색', query: '받을 수 있는 교내 장학금 후보 추천해줘', icon: 'benefit' },
    { title: 'C+ 재수강 조건', query: 'C+ 과목도 재수강할 수 있나요?', icon: 'calc' },
  ],
  graduating: [
    { title: '졸업 · 취업 통합 계획', query: '졸업 준비랑 취업 준비 같이 하려고 하는데 계획 좀 세워줘', icon: 'grad' },
    { title: '졸업유예 신청 방법', query: '졸업을 미루려면 어떻게 해야 하나요?', icon: 'admin' },
    { title: '목표 평점 달성 계산', query: '현재 105학점에 평점 3.6인데 남은 25학점으로 목표 평점 3.8 가능할까?', icon: 'calc' },
    { title: '취업 지원 서비스', query: '대학일자리플러스센터 취업 지원 서비스 알려줘', icon: 'career' },
  ],
  graduate: [
    { title: '대학원 학위취득 계획', query: '일반대학원 석사 학위취득 준비 계획 정리해줘', icon: 'grad' },
    { title: '대학원 휴학 횟수', query: '대학원생은 몇 학기까지 휴학할 수 있나요?', icon: 'admin' },
    { title: '대학원 학기당 학점', query: '일반대학원생은 한 학기에 최대 몇 학점까지 취득할 수 있나요?', icon: 'rule' },
    { title: '무료 MATLAB · SPSS', query: 'MATLAB이나 SPSS 통계 프로그램 무료로 쓸 수 있나요?', icon: 'benefit' },
  ],
  alumni: [
    { title: '인터넷 증명발급', query: '인터넷 증명발급 비용과 방법이 어떻게 되나요?', icon: 'admin' },
    { title: '졸업 후 SW 이용', query: '졸업생도 IT4U 소프트웨어(MS 365)를 쓸 수 있나요?', icon: 'benefit' },
    { title: '졸업생 취업 컨설팅', query: '졸업생도 대학일자리플러스센터 취업 상담을 받을 수 있나요?', icon: 'career' },
    { title: '졸업생 맞춤정보', query: '졸업생 맞춤정보는 어디서 확인하나요?', icon: 'grad' },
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
  personalSnapshot,
  personalSummary,
  onToggleFavorite,
  onChangeScope,
  onSend,
  onCancel,
  onOpenArticle,
  onNavigateTab,
  onOpenSettings,
  onConfirmPersonalMutation,
  onCancelPersonalMutation,
}: ChatPageProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const userScrolledUpRef = useRef(false);
  const [showScrollBtn, setShowScrollBtn] = useState(false);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isUp = distanceFromBottom > 140;
    userScrolledUpRef.current = isUp;
    setShowScrollBtn(isUp);
  };

  const scrollToLatest = () => {
    userScrolledUpRef.current = false;
    setShowScrollBtn(false);
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    // Only auto-scroll when user is near bottom (protect reading position during generation)
    if (!userScrolledUpRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, isSearching]);

  const hasMessages = messages.length > 0;
  const hasPersonalData = Boolean(
    personalSnapshot &&
      (personalSnapshot.courses.length > 0 ||
        personalSnapshot.timetable.length > 0 ||
        personalSnapshot.tasks.length > 0)
  );

  if (!hasMessages) {
    const now = new Date();
    const todayKo = (['일', '월', '화', '수', '목', '금', '토'] as const)[now.getDay()];
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const scopedTimetable = personalSnapshot
      ? filterTimetableByActiveTerm(personalSnapshot.timetable, personalSnapshot.profile)
      : [];
    const todayClasses = scopedTimetable
      .filter((e) => e.dayOfWeek === todayKo)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    const nextClass = personalSnapshot
      ? getNextClassToday(personalSnapshot.timetable, now, personalSnapshot.profile)
      : null;
    const openTasks = (personalSnapshot?.tasks ?? [])
      .filter((t) => !t.completed)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 2);
    const officialEvents = lifeItems
      .filter((item) => item.type === 'academic_event')
      .slice(0, 2);

    const calcDDay = (isoDate: string): string => {
      const a = new Date(`${todayIso}T00:00:00`).getTime();
      const b = new Date(`${isoDate}T00:00:00`).getTime();
      const diff = Math.round((b - a) / (1000 * 60 * 60 * 24));
      if (diff === 0) return 'D-Day';
      return diff > 0 ? `D-${diff}` : `D+${Math.abs(diff)}`;
    };

    /* ==================== CHATBOT-FIRST WELCOME SCREEN ==================== */
    return (
      <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-8 sm:py-12">
        <div className="w-full max-w-[760px] space-y-7">
          {/* Clean Centered DAN:IT Brand Greeting */}
          <div className="flex flex-col items-center text-center">
            <BrandMark
              variant="default"
              size={88}
              ariaLabel="단잇(DAN:IT) 곰 마스코트"
              className="mb-3 drop-shadow-xs"
            />
            <div className="mb-2 flex flex-wrap items-center justify-center gap-2">
              <DanitWordmark />
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-tint)] px-3 py-0.5 text-[12px] font-bold text-[var(--primary)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#FFC83D]" aria-hidden="true" />
                단국과 학생을 잇다
              </span>
            </div>
            <h1 className="text-[26px] leading-tight font-bold tracking-tight text-[var(--text-primary)] sm:text-[34px]">
              당신의 단국생활을 더 쉽게.
            </h1>
            <p className="mt-2 text-[16px] text-[var(--text-secondary)]">
              입학부터 졸업까지, 무엇이든 물어보세요.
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
              onCancel={onCancel}
              onOpenSettings={onOpenSettings}
              variant="hero"
            />
            <p className="text-center text-[13px] text-[var(--text-secondary)]">
              {modelProgress.state === 'loading'
                ? `의미 검색 준비 중 (${modelProgress.progress}%) · 지금 바로 키워드 검색으로 질문할 수 있어요.`
                : modelProgress.state === 'error'
                  ? '키워드 검색 모드로 동작 중이며 공식 학칙 조항을 바로 찾아드립니다.'
                  : '공식 학칙·시행세칙과 학교 안내 기반 · 외부 전송 없이 기기 내 AI로 처리합니다.'}
            </p>
          </div>

          {/* Today's DAN:IT Compact Personalized Panel (ONLY when user has saved personal data) */}
          {hasPersonalData && personalSnapshot && personalSummary && (
            <div className="rounded-2xl border border-[#dbeafe] bg-white p-4 shadow-2xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-[var(--primary)] px-2.5 py-0.5 text-[11px] font-bold text-white">
                    오늘의 단잇
                  </span>
                  <span className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
                    {todayKo}요일 · 로컬 개인 데이터 기반
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {personalSummary.retakeCandidates.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onSend('내 재수강 전략 추천해줘')}
                      className="rounded-lg bg-[var(--accent-tint)] px-2.5 py-1 text-[12px] font-semibold text-[var(--primary)] hover:bg-blue-100"
                    >
                      재수강 전략 분석
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigateTab('mydanit')}
                    className="text-[12px] font-semibold text-[var(--accent)] hover:underline"
                  >
                    MY 단잇 열기 →
                  </button>
                </div>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-3 text-[12.5px]">
                {/* Today's Classes */}
                <div className="rounded-xl bg-[var(--surface-elevated)] p-3">
                  <div className="flex items-center gap-1 font-bold text-[var(--primary)]">
                    <Clock className="h-3.5 w-3.5 text-[var(--accent)]" />
                    오늘 수업 ({todayClasses.length})
                  </div>
                  {nextClass ? (
                    <p className="mt-1 text-[var(--text-primary)]">
                      다음: <strong>{nextClass.courseName}</strong> ({nextClass.startTime}
                      {nextClass.room ? `, ${nextClass.room}` : ''})
                    </p>
                  ) : todayClasses.length > 0 ? (
                    <p className="mt-1 text-[var(--text-secondary)]">오늘 남은 수업이 없어요.</p>
                  ) : (
                    <p className="mt-1 text-[var(--text-secondary)]">오늘 등록된 수업 없음</p>
                  )}
                </div>

                {/* Personal Tasks / Exams */}
                <div className="rounded-xl bg-[var(--surface-elevated)] p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[var(--primary)]">다가오는 할 일</span>
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                      개인 일정
                    </span>
                  </div>
                  {openTasks.length > 0 ? (
                    <ul className="mt-1 space-y-0.5 text-[var(--text-primary)]">
                      {openTasks.map((t) => (
                        <li key={t.id} className="truncate">
                          <span className="font-bold text-[var(--accent)]">{calcDDay(t.dueDate)}</span>{' '}
                          {t.title}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-[var(--text-secondary)]">미완료 개인 일정 없음</p>
                  )}
                </div>

                {/* GPA / Graduation Progress */}
                <div className="rounded-xl bg-[var(--surface-elevated)] p-3">
                  <div className="font-bold text-[var(--primary)]">학점 · 졸업 진행</div>
                  <p className="mt-1 text-[var(--text-primary)]">
                    평점{' '}
                    <strong>
                      {personalSummary.cumulativeGpa !== null
                        ? personalSummary.cumulativeGpa.toFixed(2)
                        : '-'}
                    </strong>{' '}
                    · 취득 <strong>{personalSummary.earnedCredits}학점</strong>
                  </p>
                  {personalSummary.graduationProgress.percent !== null && (
                    <p className="text-[11.5px] text-emerald-700">
                      사용자 목표 대비 {personalSummary.graduationProgress.percent}% 달성
                    </p>
                  )}
                </div>
              </div>

              {officialEvents.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2 text-[12px] text-[var(--text-secondary)]">
                  <span className="rounded bg-[var(--accent-tint)] px-1.5 py-0.5 text-[10.5px] font-bold text-[var(--primary)]">
                    공식 일정
                  </span>
                  {officialEvents.map((ev) => (
                    <span key={ev.id} className="truncate">
                      {ev.title}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 4 Role-Tailored Recommended Question Cards */}
          <div className="grid gap-3 sm:grid-cols-2">
            {ROLE_PROMPTS[profile.role].map((item) => {
              const Icon = PROMPT_ICONS[item.icon];
              return (
                <button
                  key={item.query}
                  type="button"
                  disabled={!isReady}
                  onClick={() => onSend(item.query)}
                  className="group flex min-h-[82px] flex-col justify-between rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left transition duration-150 hover:border-[var(--accent)] hover:bg-[var(--accent-tint)]/50 active:scale-[0.99] disabled:opacity-50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--primary)]">
                      <Icon className="h-3.5 w-3.5 text-[var(--accent)]" />
                      {item.title}
                    </span>
                    <ArrowUpRight className="h-4 w-4 text-[#94a3b8] transition group-hover:text-[var(--accent)]" />
                  </div>
                  <p className="mt-1.5 text-[14.5px] leading-snug text-[var(--text-primary)]">
                    {item.query}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Clear Non-Official Student Project & Privacy Notice */}
          <p className="text-center text-[12px] text-[#94a3b8]">
            단국대학교 공식 서비스가 아닌 2026 CTL Championship 학생 공모전 프로젝트입니다 · 로그인·개인정보 수집 없음
          </p>
        </div>
      </div>
    );
  }

  /* ==================== ACTIVE CONVERSATION VIEW ==================== */
  return (
    <div className="relative flex flex-1 flex-col overflow-hidden">
      {/* Scrollable Message Stream */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 py-6 sm:px-6"
      >
        <div className="mx-auto max-w-[820px] space-y-8 pb-6">
          {messages.map((msg) =>
            msg.role === 'user' ? (
              <div key={msg.id} className="animate-msg-in flex justify-end">
                <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-[var(--primary)] px-4 py-3 text-[16px] leading-relaxed text-white sm:max-w-[75%]">
                  {msg.text}
                </div>
              </div>
            ) : (
              <div key={msg.id} className="animate-msg-in flex items-start gap-3">
                <BrandMark variant="compact" size={32} className="mt-0.5 shrink-0" />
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
                      onConfirmPersonalMutation={onConfirmPersonalMutation}
                      onCancelPersonalMutation={onCancelPersonalMutation}
                    />
                  ) : (
                    <p className="text-[16px] leading-[1.7] text-[var(--text-primary)]">
                      {msg.text}
                    </p>
                  )}
                </div>
              </div>
            )
          )}

          {isSearching && (
            <div className="animate-msg-in flex items-start gap-3" role="status" aria-live="polite">
              <BrandMark variant="compact" size={32} className="shrink-0 animate-pulse" />
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[15px] text-[var(--text-secondary)]">
                단잇이 공식 학칙과 학교 안내에서 근거를 확인하고 있어요…
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Floating Scroll-to-Latest Button (when user scrolled up) */}
      {showScrollBtn && (
        <div className="pointer-events-none absolute right-0 bottom-28 left-0 z-10 flex justify-center">
          <button
            type="button"
            onClick={scrollToLatest}
            className="pointer-events-auto inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-[13px] font-semibold text-[var(--primary)] shadow-md transition hover:bg-[var(--accent-tint)]"
          >
            <ArrowDown className="h-3.5 w-3.5" />
            최신 답변으로 이동
          </button>
        </div>
      )}

      {/* Sticky Bottom Composer */}
      <div className="pb-safe shrink-0 border-t border-[var(--border)] bg-[var(--bg)]/95 px-4 pt-3 backdrop-blur sm:px-6">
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
            onCancel={onCancel}
            onOpenSettings={onOpenSettings}
            variant="bottom"
            placeholder="후속 질문이나 새로운 주제를 입력해 주세요"
          />
        </div>
      </div>
    </div>
  );
}
