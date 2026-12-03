import {
  Award,
  BookOpen,
  Briefcase,
  Building2,
  Calculator,
  Calendar,
  ClipboardList,
  Compass,
  Cpu,
  Gift,
  GraduationCap,
  History,
  Info,
  MessageSquare,
  RefreshCw,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import type { ModelProgress } from '../../types/regulation';

export type ActiveTab =
  | 'chat'
  | 'benefits'
  | 'graduation'
  | 'gpa'
  | 'guides'
  | 'scholarship'
  | 'career'
  | 'extracurricular'
  | 'calendar'
  | 'services'
  | 'revisions'
  | 'explore'
  | 'about';

interface HeaderProps {
  activeTab: ActiveTab;
  onChangeTab: (tab: ActiveTab) => void;
  modelProgress: ModelProgress;
  onRetryModel: () => void;
}

const NAV_ITEMS: Array<{ id: ActiveTab; label: string; icon: typeof MessageSquare }> = [
  { id: 'chat', label: 'AI 학칙 검색', icon: MessageSquare },
  { id: 'benefits', label: '학교 혜택', icon: Gift },
  { id: 'graduation', label: '졸업 준비', icon: GraduationCap },
  { id: 'gpa', label: '학점 관리', icon: Calculator },
  { id: 'guides', label: '학사행정 가이드', icon: ClipboardList },
  { id: 'scholarship', label: '장학금', icon: Award },
  { id: 'career', label: '취업 및 진로', icon: Briefcase },
  { id: 'extracurricular', label: '비교과 프로그램', icon: Compass },
  { id: 'calendar', label: '학사일정', icon: Calendar },
  { id: 'services', label: '교내 서비스', icon: Building2 },
  { id: 'revisions', label: '학칙 개정사항', icon: History },
  { id: 'explore', label: '학칙 탐색', icon: BookOpen },
  { id: 'about', label: '시스템 안내', icon: Info },
];

export function Header({ activeTab, onChangeTab, modelProgress, onRetryModel }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      {/* Contest disclaimer top strip */}
      <div className="bg-[#0a2a5e] px-3 py-1.5 text-center text-xs text-blue-100">
        2026 CTL Championship 학생공모전 프로젝트 · 공식 규정 해석이 필요한 경우{' '}
        <a
          href="https://rule.dankook.ac.kr/"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-white underline underline-offset-2 hover:text-blue-200"
        >
          단국대학교 규정관리시스템
        </a>
        을 확인하세요.
      </div>

      {/* Top Brand + AI Status */}
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <button
          type="button"
          onClick={() => onChangeTab('chat')}
          className="flex items-center gap-2.5 text-left"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0a2a5e] text-white shadow-sm">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-base font-bold tracking-tight text-[#0a2a5e]">
                단국學칙 AI
              </span>
              <span className="hidden rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#14499b] sm:inline">
                DKU Rule Finder · 통합 대학생활
              </span>
            </div>
            <p className="text-[11px] text-slate-500">복잡한 학칙과 대학생활을 한 번의 질문으로</p>
          </div>
        </button>

        {/* AI Model Status Pill */}
        <div className="flex items-center gap-2 text-xs">
          {modelProgress.state === 'ready' && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700">
              <Cpu className="h-3.5 w-3.5" />
              AI 하이브리드 ({modelProgress.backend === 'webgpu' ? 'WebGPU' : 'WASM'})
            </span>
          )}
          {modelProgress.state === 'loading' && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 font-medium text-[#14499b]">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              AI 모델 로딩 {modelProgress.progress}% (키워드 검색 가능)
            </span>
          )}
          {modelProgress.state === 'idle' && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-600">
              키워드 검색 준비됨
            </span>
          )}
          {modelProgress.state === 'error' && (
            <button
              type="button"
              onClick={onRetryModel}
              title="AI 의미 검색 모델 다시 불러오기"
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 font-medium text-amber-800 hover:bg-amber-100"
            >
              <WifiOff className="h-3.5 w-3.5" />
              키워드 모드 (AI 재시도)
            </button>
          )}
        </div>
      </div>

      {/* Horizontal Scrollable Full Navigation */}
      <div className="border-t border-slate-100 bg-slate-50/70">
        <nav
          aria-label="전체 서비스 메뉴"
          className="mx-auto flex max-w-6xl items-center gap-1 overflow-x-auto px-4 py-1.5"
        >
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onChangeTab(id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-[#0a2a5e] text-white shadow-2xs'
                    : 'text-slate-600 hover:bg-white hover:text-[#0a2a5e]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            );
          })}
        </nav>
      </div>

      {modelProgress.state === 'loading' && (
        <div className="h-1 w-full bg-slate-100">
          <div
            className="h-full bg-[#14499b] transition-all duration-300"
            style={{ width: `${modelProgress.progress}%` }}
          />
        </div>
      )}
    </header>
  );
}
