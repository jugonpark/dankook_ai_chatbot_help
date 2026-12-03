import { Menu, RefreshCw, SlidersHorizontal, WifiOff } from 'lucide-react';
import { USER_ROLE_LABELS, type UserProfile } from '../../types/life';
import type { AudienceScope, ModelProgress } from '../../types/regulation';
import type { ActiveTab } from './Sidebar';

interface HeaderProps {
  activeTab: ActiveTab;
  profile: UserProfile;
  scope: AudienceScope;
  modelProgress: ModelProgress;
  onOpenMobileMenu: () => void;
  onOpenSettings: () => void;
  onRetryModel: () => void;
}

const TAB_TITLES: Record<ActiveTab, string> = {
  chat: '단국學칙 AI',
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
  onOpenMobileMenu,
  onOpenSettings,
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
        <span className="truncate text-[16px] font-bold text-[#102e60]">
          {TAB_TITLES[activeTab]}
        </span>
      </div>

      {/* Right: Plain-language Search Status + Unified Student Settings */}
      <div className="flex items-center gap-2">
        {modelProgress.state === 'loading' && (
          <span
            className="hidden items-center gap-1.5 rounded-full bg-[#eef4ff] px-3 py-1 text-[12px] font-medium text-[#102e60] sm:inline-flex"
            title="AI 의미 검색 모델을 준비하는 동안에도 키워드 검색을 바로 사용할 수 있습니다."
          >
            <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#2563eb]" />
            AI 검색 준비 중 {modelProgress.progress}%
          </span>
        )}
        {modelProgress.state === 'ready' && (
          <span className="hidden items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[12px] font-medium text-emerald-700 sm:inline-flex">
            <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
            AI 검색 준비 완료
          </span>
        )}
        {modelProgress.state === 'error' && (
          <button
            type="button"
            onClick={onRetryModel}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-[12px] font-medium text-amber-800 hover:bg-amber-100"
          >
            <WifiOff className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">키워드 검색 모드 (재시도)</span>
            <span className="sm:hidden">키워드 모드</span>
          </button>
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
