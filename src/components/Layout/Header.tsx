import { Cpu, Menu, RefreshCw, SlidersHorizontal, WifiOff } from 'lucide-react';
import { USER_ROLE_LABELS, type UserProfile } from '../../types/life';
import { AI_MODE_LABELS, type AIMode, type LocalLLMProgress } from '../../types/localLLM';
import type { AudienceScope, ModelProgress } from '../../types/regulation';
import { DanitWordmark } from '../Brand/BrandMark';
import type { ActiveTab } from './Sidebar';

interface HeaderProps {
  activeTab: ActiveTab;
  profile: UserProfile;
  scope: AudienceScope;
  modelProgress: ModelProgress;
  aiMode: AIMode;
  llmProgress: LocalLLMProgress;
  onOpenMobileMenu: () => void;
  onOpenSettings: () => void;
  onOpenAISettings: () => void;
  onRetryModel: () => void;
}

const TAB_TITLES: Record<ActiveTab, string> = {
  chat: '단잇 (DAN:IT)',
  mydanit: 'MY 단잇',
  benefits: '학교 혜택',
  graduation: '졸업 준비',
  gpa: '학점 관리',
  guides: '학사행정 가이드',
  scholarship: '장학금',
  career: '취업 및 진로',
  extracurricular: '비교과 프로그램',
  calendar: '학사일정',
  services: '교내 서비스',
  revisions: '학칙 개정사항',
  favorites: '즐겨찾기',
  explore: '공식 자료 및 출처',
  about: '서비스 정보',
};

const SCOPE_SHORT: Record<AudienceScope, string> = {
  undergraduate: '학부',
  graduate: '대학원',
  all: '전체',
};

export function Header({
  activeTab,
  profile,
  scope,
  modelProgress,
  aiMode,
  llmProgress,
  onOpenMobileMenu,
  onOpenSettings,
  onOpenAISettings,
  onRetryModel,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between border-b border-[#e2e8f0] bg-white/95 px-3 backdrop-blur sm:px-5">
      {/* Left: Mobile Drawer Toggle + Title */}
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="메뉴 열기"
          className="flex h-11 w-11 items-center justify-center rounded-xl text-[#172033] hover:bg-[#f5f7fa] lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>
        {activeTab === 'chat' ? (
          <DanitWordmark compact className="truncate" />
        ) : (
          <span className="truncate text-[16px] font-bold text-[var(--primary)]">
            {TAB_TITLES[activeTab]}
          </span>
        )}
      </div>

      {/* Right: AI Mode Pill + Unified Student Settings */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onOpenAISettings}
          aria-label="AI 대화 모드 설정"
          className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[13px] font-semibold transition ${
            aiMode !== 'fast' && llmProgress.status === 'ready'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              : llmProgress.status === 'downloading' || llmProgress.status === 'initializing'
                ? 'border-blue-200 bg-[#eef4ff] text-[#102e60]'
                : 'border-[#e2e8f0] bg-white text-[#172033] hover:border-[#2563eb] hover:bg-[#f5f7fa]'
          }`}
        >
          <Cpu className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">
            {llmProgress.status === 'downloading' || llmProgress.status === 'initializing'
              ? `AI 준비 ${llmProgress.progress}%`
              : AI_MODE_LABELS[aiMode].label}
          </span>
          <span className="sm:hidden">
            {aiMode === 'fast' ? '빠른 AI' : '로컬 AI'}
          </span>
        </button>

        {modelProgress.state === 'error' && (
          <button
            type="button"
            onClick={onRetryModel}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[12px] font-medium text-amber-800 hover:bg-amber-100"
          >
            <WifiOff className="h-3.5 w-3.5" />
            <span className="hidden md:inline">키워드 모드</span>
          </button>
        )}
        {modelProgress.state === 'loading' && (
          <span
            className="hidden items-center gap-1 rounded-full bg-[#eef4ff] px-2.5 py-1 text-[12px] font-medium text-[#102e60] md:inline-flex"
            title="의미 검색 인덱스 준비 중 (키워드 검색 즉시 가능)"
          >
            <RefreshCw className="h-3 w-3 animate-spin text-[#2563eb]" />
            {modelProgress.progress}%
          </span>
        )}

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="학생 유형 및 검색 범위 설정"
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#172033] transition hover:border-[#2563eb] hover:bg-[#f5f7fa]"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#102e60]" />
          <span>
            {USER_ROLE_LABELS[profile.role]} · {SCOPE_SHORT[scope]}
          </span>
        </button>
      </div>
    </header>
  );
}
