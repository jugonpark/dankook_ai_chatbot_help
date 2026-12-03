import { FormEvent, useMemo, useState } from 'react';
import { ArrowUp, Search, SlidersHorizontal } from 'lucide-react';
import { USER_ROLE_LABELS, type LifeItem, type UserProfile } from '../../types/life';
import type { Article, AudienceScope } from '../../types/regulation';

interface ChatComposerProps {
  isReady: boolean;
  isSearching: boolean;
  scope: AudienceScope;
  profile: UserProfile;
  articles: Article[];
  lifeItems: LifeItem[];
  onSubmit: (query: string) => void;
  onOpenSettings: () => void;
  variant?: 'hero' | 'bottom';
  placeholder?: string;
}

const SCOPE_LABELS: Record<AudienceScope, string> = {
  undergraduate: '학부 규정',
  graduate: '대학원 규정',
  all: '전체 규정',
};

export function ChatComposer({
  isReady,
  isSearching,
  scope,
  profile,
  articles,
  lifeItems,
  onSubmit,
  onOpenSettings,
  variant = 'hero',
  placeholder,
}: ChatComposerProps) {
  const [input, setInput] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);

  // Build real autocomplete pool from verified example questions, article titles, and life item titles
  const suggestionPool = useMemo(() => {
    const pool: string[] = [];
    const seen = new Set<string>();
    const add = (text: string) => {
      const t = text.trim();
      if (t && !seen.has(t)) {
        seen.add(t);
        pool.push(t);
      }
    };
    for (const a of articles) {
      if (a.status !== 'active') continue;
      for (const q of a.example_questions) add(q);
    }
    for (const it of lifeItems) {
      add(it.title);
    }
    for (const a of articles) {
      if (a.status === 'active' && a.article_title) {
        add(`${a.regulation_name} ${a.article_number} ${a.article_title}`);
      }
    }
    return pool;
  }, [articles, lifeItems]);

  const suggestions = useMemo(() => {
    const q = input.trim().toLowerCase();
    if (q.length < 2) return [];
    return suggestionPool.filter((s) => s.toLowerCase().includes(q)).slice(0, 5);
  }, [input, suggestionPool]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = input.trim();
    if (!q || !isReady || isSearching) return;
    setInput('');
    setShowSuggestions(false);
    onSubmit(q);
  };

  const handlePickSuggestion = (s: string) => {
    setInput('');
    setShowSuggestions(false);
    onSubmit(s);
  };

  const isHero = variant === 'hero';

  return (
    <div className="relative w-full">
      {/* Autocomplete dropdown */}
      {showSuggestions && suggestions.length > 0 && (
        <div
          role="listbox"
          aria-label="질문 자동완성"
          className={`absolute right-0 left-0 z-20 overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white shadow-lg ${
            isHero ? 'top-full mt-2' : 'bottom-full mb-2'
          }`}
        >
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              role="option"
              onMouseDown={(e) => {
                e.preventDefault();
                handlePickSuggestion(s);
              }}
              className="flex w-full items-center gap-2.5 border-b border-slate-100 px-4 py-3 text-left text-sm text-[#172033] transition last:border-0 hover:bg-[#eef4ff]"
            >
              <Search className="h-4 w-4 shrink-0 text-[#64748b]" />
              <span className="truncate">{s}</span>
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className={`rounded-2xl border bg-white transition focus-within:border-[#2563eb] focus-within:ring-2 focus-within:ring-[#2563eb]/20 ${
          isHero
            ? 'border-[#cbd5e1] p-2.5 shadow-sm'
            : 'border-[#e2e8f0] p-2 shadow-sm'
        }`}
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setShowSuggestions(true);
            }}
            onFocus={() => setShowSuggestions(true)}
            onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setShowSuggestions(false);
            }}
            disabled={!isReady}
            aria-label="단국대 학칙 및 대학생활 질문 입력"
            placeholder={
              placeholder ??
              (isReady
                ? '예: C+ 과목도 재수강할 수 있나요? / 무료 MS 365 설치 방법'
                : '학칙과 학교 안내 데이터를 준비하는 중…')
            }
            className={`min-h-[44px] w-full flex-1 bg-transparent px-3 text-[16px] text-[#172033] placeholder:text-[#94a3b8] focus:outline-none ${
              isHero ? 'py-2.5' : 'py-1.5'
            }`}
          />
          <button
            type="submit"
            disabled={!isReady || !input.trim() || isSearching}
            aria-label="질문 전송"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#102e60] text-white transition hover:bg-[#0b2247] disabled:bg-slate-200 disabled:text-slate-400"
          >
            <ArrowUp className="h-5 w-5" />
          </button>
        </div>

        {/* Inline unified profile & scope bar inside hero composer */}
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-2 pt-2 text-[13px] text-[#64748b]">
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2 py-1 font-medium text-[#102e60] transition hover:bg-[#eef4ff]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>
              {USER_ROLE_LABELS[profile.role]} · {SCOPE_LABELS[scope]}
              {profile.campus !== 'both'
                ? ` · ${profile.campus === 'jukjeon' ? '죽전' : '천안'}`
                : ''}
            </span>
          </button>
          <span className="hidden text-[12px] text-[#94a3b8] sm:inline">
            Enter로 질문 전송 · 공식 학칙 및 학교 안내 기반
          </span>
        </div>
      </form>
    </div>
  );
}
