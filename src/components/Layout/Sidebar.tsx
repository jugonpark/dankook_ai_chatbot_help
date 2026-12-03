import { useState } from 'react';
import {
  Award,
  Bookmark,
  BookOpen,
  Briefcase,
  Building2,
  Calculator,
  Calendar,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Compass,
  Gift,
  GraduationCap,
  History,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatSession } from '../../hooks/useChatSessions';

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
  | 'favorites'
  | 'explore'
  | 'about';

interface SidebarProps {
  activeTab: ActiveTab;
  collapsed: boolean;
  mobileOpen: boolean;
  sessions: ChatSession[];
  activeSessionId: string | null;
  favoritesCount: number;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onSelectTab: (tab: ActiveTab) => void;
  onNewChat: () => void;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
}

const CORE_MENU: Array<{ id: ActiveTab; label: string; icon: typeof MessageSquare }> = [
  { id: 'chat', label: 'AI 챗봇', icon: MessageSquare },
  { id: 'benefits', label: '학교 혜택', icon: Gift },
  { id: 'graduation', label: '졸업 준비', icon: GraduationCap },
  { id: 'gpa', label: '학점 관리', icon: Calculator },
  { id: 'guides', label: '학사행정', icon: ClipboardList },
];

const MORE_MENU: Array<{ id: ActiveTab; label: string; icon: typeof Award }> = [
  { id: 'scholarship', label: '장학금', icon: Award },
  { id: 'career', label: '취업 및 진로', icon: Briefcase },
  { id: 'extracurricular', label: '비교과 프로그램', icon: Compass },
  { id: 'calendar', label: '학사일정', icon: Calendar },
  { id: 'services', label: '교내 서비스', icon: Building2 },
  { id: 'revisions', label: '학칙 개정사항', icon: History },
];

export function Sidebar({
  activeTab,
  collapsed,
  mobileOpen,
  sessions,
  activeSessionId,
  favoritesCount,
  onToggleCollapse,
  onCloseMobile,
  onSelectTab,
  onNewChat,
  onSelectSession,
  onDeleteSession,
}: SidebarProps) {
  const [moreOpen, setMoreOpen] = useState(
    MORE_MENU.some((m) => m.id === activeTab)
  );

  const handleNav = (tab: ActiveTab) => {
    onSelectTab(tab);
    onCloseMobile();
  };

  const handleNew = () => {
    onNewChat();
    onSelectTab('chat');
    onCloseMobile();
  };

  const renderContent = (isCompact: boolean) => (
    <div className="flex h-full flex-col bg-white text-[#172033]">
      {/* Brand + Collapse/Close */}
      <div className="flex h-14 items-center justify-between border-b border-[#e2e8f0] px-3">
        {!isCompact && (
          <button
            type="button"
            onClick={handleNew}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#102e60] text-white">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <span className="block text-[15px] font-bold tracking-tight text-[#102e60]">
                단국學칙 AI
              </span>
              <span className="block text-[11px] text-[#64748b]">DKU Rule Finder</span>
            </div>
          </button>
        )}

        {/* Desktop collapse button */}
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={isCompact ? '사이드바 펼치기' : '사이드바 접기'}
          title={isCompact ? '사이드바 펼치기' : '사이드바 접기'}
          className="hidden h-10 w-10 items-center justify-center rounded-xl text-[#64748b] transition hover:bg-[#f5f7fa] hover:text-[#172033] lg:flex"
        >
          {isCompact ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
        </button>

        {/* Mobile close button */}
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="메뉴 닫기"
          className="flex h-11 w-11 items-center justify-center rounded-xl text-[#64748b] hover:bg-[#f5f7fa] lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary CTA: New Chat */}
      <div className="p-3">
        <button
          type="button"
          onClick={handleNew}
          title="새로운 대화"
          className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#102e60] px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0b2247] ${
            isCompact ? 'px-0' : ''
          }`}
        >
          <Plus className="h-4 w-4 shrink-0" />
          {!isCompact && <span>새로운 대화</span>}
        </button>
      </div>

      {/* Scrollable Navigation Body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-2.5 pb-4">
        {/* Core Menu */}
        <nav aria-label="주요 메뉴" className="space-y-0.5">
          {CORE_MENU.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleNav(id)}
                title={isCompact ? label : undefined}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[42px] w-full items-center gap-3 rounded-xl px-3 py-2 text-[14px] font-medium transition ${
                  active
                    ? 'bg-[#eef4ff] font-semibold text-[#102e60]'
                    : 'text-[#172033] hover:bg-[#f5f7fa]'
                } ${isCompact ? 'justify-center px-0' : ''}`}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" />
                {!isCompact && <span className="truncate">{label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Collapsible More Services */}
        {!isCompact && (
          <div>
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              className="flex min-h-[38px] w-full items-center justify-between rounded-xl px-3 py-1.5 text-[13px] font-semibold text-[#64748b] transition hover:bg-[#f5f7fa] hover:text-[#172033]"
            >
              <span>전체 서비스</span>
              {moreOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
            {moreOpen && (
              <div className="mt-1 space-y-0.5 pl-1">
                {MORE_MENU.map(({ id, label, icon: Icon }) => {
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleNav(id)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[14px] transition ${
                        active
                          ? 'bg-[#eef4ff] font-semibold text-[#102e60]'
                          : 'text-[#475569] hover:bg-[#f5f7fa] hover:text-[#172033]'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Recent Chat History */}
        {!isCompact && sessions.length > 0 && (
          <div className="border-t border-[#e2e8f0] pt-3">
            <p className="mb-1.5 px-3 text-[12px] font-semibold text-[#64748b]">최근 대화</p>
            <div className="space-y-0.5">
              {sessions.slice(0, 8).map((s) => {
                const isCurrent = activeTab === 'chat' && activeSessionId === s.id;
                return (
                  <div
                    key={s.id}
                    className={`group flex items-center justify-between rounded-xl transition ${
                      isCurrent ? 'bg-[#eef4ff] text-[#102e60]' : 'hover:bg-[#f5f7fa]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSession(s.id);
                        handleNav('chat');
                      }}
                      className="min-h-[38px] flex-1 truncate px-3 py-2 text-left text-[13px] font-medium"
                    >
                      {s.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSession(s.id)}
                      aria-label={`'${s.title}' 대화 삭제`}
                      className="mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#94a3b8] opacity-70 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Utility Links */}
      <div className="space-y-0.5 border-t border-[#e2e8f0] p-2.5">
        <button
          type="button"
          onClick={() => handleNav('favorites')}
          title={isCompact ? '즐겨찾기' : undefined}
          className={`flex min-h-[42px] w-full items-center justify-between rounded-xl px-3 py-2 text-[14px] transition ${
            activeTab === 'favorites'
              ? 'bg-[#eef4ff] font-semibold text-[#102e60]'
              : 'text-[#475569] hover:bg-[#f5f7fa] hover:text-[#172033]'
          } ${isCompact ? 'justify-center px-0' : ''}`}
        >
          <span className="flex items-center gap-3">
            <Bookmark className="h-[18px] w-[18px] shrink-0" />
            {!isCompact && <span>즐겨찾기</span>}
          </span>
          {!isCompact && favoritesCount > 0 && (
            <span className="rounded-full bg-[#eef4ff] px-2 py-0.5 text-[11px] font-semibold text-[#102e60]">
              {favoritesCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleNav('explore')}
          title={isCompact ? '공식 자료 및 출처' : undefined}
          className={`flex min-h-[42px] w-full items-center gap-3 rounded-xl px-3 py-2 text-[14px] transition ${
            activeTab === 'explore'
              ? 'bg-[#eef4ff] font-semibold text-[#102e60]'
              : 'text-[#475569] hover:bg-[#f5f7fa] hover:text-[#172033]'
          } ${isCompact ? 'justify-center px-0' : ''}`}
        >
          <BookOpen className="h-[18px] w-[18px] shrink-0" />
          {!isCompact && <span className="truncate">공식 자료 및 출처</span>}
        </button>

        <button
          type="button"
          onClick={() => handleNav('about')}
          title={isCompact ? '서비스 정보' : undefined}
          className={`flex min-h-[42px] w-full items-center gap-3 rounded-xl px-3 py-2 text-[14px] transition ${
            activeTab === 'about'
              ? 'bg-[#eef4ff] font-semibold text-[#102e60]'
              : 'text-[#475569] hover:bg-[#f5f7fa] hover:text-[#172033]'
          } ${isCompact ? 'justify-center px-0' : ''}`}
        >
          <Settings className="h-[18px] w-[18px] shrink-0" />
          {!isCompact && <span className="truncate">서비스 정보 및 설정</span>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        aria-label="사이드바 내비게이션"
        className={`hidden shrink-0 border-r border-[#e2e8f0] bg-white transition-all duration-200 lg:block ${
          collapsed ? 'w-[68px]' : 'w-[256px]'
        }`}
      >
        {renderContent(collapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="모바일 메뉴"
        >
          <div
            className="fixed inset-0 bg-[#172033]/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full w-[280px] max-w-[85vw] shadow-xl">
            {renderContent(false)}
          </div>
        </div>
      )}
    </>
  );
}
