import { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Search, SlidersHorizontal, Square } from 'lucide-react';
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
  onCancel?: () => void;
  onOpenSettings: () => void;
  variant?: 'hero' | 'bottom';
  placeholder?: string;
}

const SCOPE_LABELS: Record<AudienceScope, string> = {
  undergraduate: '학부 규정',
  graduate: '대학원 규정',
  all: '전체 규정',
};

const MAX_TEXTAREA_HEIGHT = 168; // ~6-7 lines

export function ChatComposer({
  isReady,
  isSearching,
  scope,
  profile,
  articles,
  lifeItems,
  onSubmit,
  onCancel,
  onOpenSettings,
  variant = 'hero',
  placeholder,
}: ChatComposerProps) {
  const [input, setInput] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isComposingRef = useRef(false);

  // Auto-resize textarea height between 1 line and ~6 lines
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`;
  }, [input]);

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
    if (q.length < 2 || q.includes('\n')) return [];
    return suggestionPool.filter((s) => s.toLowerCase().includes(q)).slice(0, 5);
  }, [input, suggestionPool]);

  const submitQuery = (raw: string) => {
    const q = raw.trim();
    if (!q || !isReady || isSearching) return;
    setInput('');
    setShowSuggestions(false);
    setActiveIdx(-1);
    onSubmit(q);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitQuery(input);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Prevent premature submission during Korean IME syllable composition
    if (isComposingRef.current || e.nativeEvent.isComposing || e.keyCode === 229) {
      return;
    }

    if (showSuggestions && suggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((prev) => (prev + 1) % suggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowSuggestions(false);
        setActiveIdx(-1);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && activeIdx >= 0 && suggestions[activeIdx]) {
        e.preventDefault();
        submitQuery(suggestions[activeIdx]);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitQuery(input);
    }
  };

  const isHero = variant === 'hero';

  return (
    <div className="relative w-full">
      {/* Autocomplete dropdown with keyboard navigation */}
      {showSuggestions && suggestions.length > 0 && !isSearching && (
        <div
          role="listbox"
          aria-label="질문 자동완성"
          className={`absolute right-0 left-0 z-20 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-lg ${
            isHero ? 'top-full mt-2' : 'bottom-full mb-2'
          }`}
        >
          {suggestions.map((s, idx) => {
            const isHighlighted = idx === activeIdx;
            return (
              <button
                key={s}
                type="button"
                role="option"
                aria-selected={isHighlighted}
                onMouseDown={(e) => {
                  e.preventDefault();
                  submitQuery(s);
                }}
                onMouseEnter={() => setActiveIdx(idx)}
                className={`flex min-h-[44px] w-full items-center gap-2.5 border-b border-slate-100 px-4 py-3 text-left text-[14px] text-[var(--text-primary)] transition last:border-0 ${
                  isHighlighted ? 'bg-[var(--accent-tint)] font-medium' : 'hover:bg-[var(--accent-tint)]'
                }`}
              >
                <Search className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                <span className="truncate">{s}</span>
              </button>
            );
          })}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className={`rounded-2xl border bg-[var(--surface)] transition-all duration-150 focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent)]/20 ${
          isHero
            ? 'border-[#cbd5e1] p-2.5 shadow-sm'
            : 'border-[var(--border)] p-2 shadow-sm'
        }`}
      >
        <div className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setShowSuggestions(true);
              setActiveIdx(-1);
            }}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={() => {
              isComposingRef.current = false;
            }}
            onFocus={() => setShowSuggestions(true)}
            onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
            onKeyDown={handleKeyDown}
            disabled={!isReady}
            aria-label="단국대 학칙 및 대학생활 질문 입력"
            placeholder={
              placeholder ??
              (isReady
                ? '예: C+ 과목 재수강 조건 알려줘 / 현재 평점 3.5인데 3.8 가능할까?'
                : '학칙과 학교 안내 데이터를 준비하는 중…')
            }
            className={`max-h-[168px] min-h-[44px] w-full flex-1 resize-none bg-transparent px-3 text-[16px] leading-[1.55] text-[var(--text-primary)] placeholder:text-[#94a3b8] focus:outline-none ${
              isHero ? 'py-2.5' : 'py-2'
            }`}
          />

          {isSearching && onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              aria-label="답변 생성 중지"
              title="답변 생성 중지"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white transition duration-150 hover:bg-rose-700 active:scale-95"
            >
              <Square className="h-4 w-4 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!isReady || !input.trim() || isSearching}
              aria-label="질문 전송"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--primary)] text-white transition duration-150 hover:bg-[var(--primary-hover)] active:scale-95 disabled:bg-slate-200 disabled:text-slate-400"
            >
              <ArrowUp className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Inline unified profile & scope bar */}
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-2 pt-2 text-[13px] text-[var(--text-secondary)]">
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-2 py-1 font-medium text-[var(--primary)] transition hover:bg-[var(--accent-tint)]"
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
            Enter 전송 · Shift+Enter 줄바꿈 · 기기 내 AI 처리
          </span>
        </div>
      </form>
    </div>
  );
}
