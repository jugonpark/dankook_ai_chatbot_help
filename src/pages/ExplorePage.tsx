import { useMemo, useState } from 'react';
import { BookOpen, ChevronRight, Search } from 'lucide-react';
import type { Article, Regulation } from '../types/regulation';

interface ExplorePageProps {
  regulations: Regulation[];
  articles: Article[];
  onOpenArticle: (article: Article) => void;
}

export function ExplorePage({ regulations, articles, onOpenArticle }: ExplorePageProps) {
  const [selectedRegId, setSelectedRegId] = useState<string>('2-1-1');
  const [selectedChapter, setSelectedChapter] = useState<string>('ALL');
  const [keyword, setKeyword] = useState('');
  const [includeDeleted, setIncludeDeleted] = useState(false);

  const regArticles = useMemo(
    () => articles.filter((a) => a.regulation_id === selectedRegId),
    [articles, selectedRegId]
  );

  const chapters = useMemo(() => {
    const list: string[] = [];
    for (const a of regArticles) {
      if (a.chapter && !list.includes(a.chapter)) list.push(a.chapter);
    }
    return list;
  }, [regArticles]);

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return regArticles.filter((a) => {
      if (!includeDeleted && a.status === 'deleted') return false;
      if (selectedChapter !== 'ALL' && a.chapter !== selectedChapter) return false;
      if (!q) return true;
      return (
        a.article_number.toLowerCase().includes(q) ||
        a.article_title.toLowerCase().includes(q) ||
        a.display_text.toLowerCase().includes(q) ||
        a.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [regArticles, includeDeleted, selectedChapter, keyword]);

  const currentReg = regulations.find((r) => r.id === selectedRegId);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:px-6">
      <div>
        <h1 className="text-[24px] font-bold text-[#102e60] sm:text-[28px]">공식 자료 및 출처 (학칙 탐색)</h1>
        <p className="mt-1.5 text-[15px] leading-relaxed text-[#64748b]">
          등록된 4종의 단국대학교 공식 규정을 장·조항별로 탐색하고 원문과 개정일을 확인할 수 있습니다.
        </p>
      </div>

      {/* 4 Regulation Selector Tabs */}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {regulations.map((reg) => {
          const active = reg.id === selectedRegId;
          return (
            <button
              key={reg.id}
              type="button"
              onClick={() => {
                setSelectedRegId(reg.id);
                setSelectedChapter('ALL');
              }}
              className={`rounded-xl border p-3 text-left transition ${
                active
                  ? 'border-[#0a2a5e] bg-[#0a2a5e] text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-800 hover:border-[#14499b]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className={active ? 'text-blue-200' : 'text-slate-500'}>{reg.id}</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {reg.audience === 'undergraduate' ? '학부' : '대학원'}
                </span>
              </div>
              <div className="mt-1 text-sm font-bold">{reg.regulation_name}</div>
              <div className={`mt-1 text-[11px] ${active ? 'text-blue-100' : 'text-slate-500'}`}>
                현행 {reg.active_article_count}조 · 개정 {reg.revision_date}
              </div>
            </button>
          );
        })}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="조항 번호(예: 제7조) 또는 키워드 검색…"
            className="min-h-[44px] w-full rounded-xl border border-[#e2e8f0] bg-[#f5f7fa] py-2 pr-3 pl-9 text-[15px] text-[#172033] focus:border-[#2563eb] focus:bg-white focus:outline-none"
          />
        </div>

        <select
          value={selectedChapter}
          onChange={(e) => setSelectedChapter(e.target.value)}
          aria-label="장 선택"
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:border-[#14499b] focus:outline-none"
        >
          <option value="ALL">전체 장 ({chapters.length})</option>
          {chapters.map((ch) => (
            <option key={ch} value={ch}>
              {ch}
            </option>
          ))}
        </select>

        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={includeDeleted}
            onChange={(e) => setIncludeDeleted(e.target.checked)}
            className="rounded border-slate-300"
          />
          삭제 조항 포함
        </label>
      </div>

      {/* Results count */}
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>
          {currentReg?.regulation_name} 검색 결과 <strong className="text-slate-800">{filtered.length}</strong>건
        </span>
        {currentReg?.managing_department && <span>주관부서: {currentReg.managing_department}</span>}
      </div>

      {/* Article List */}
      <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            조건에 일치하는 조항이 없습니다.
          </div>
        ) : (
          filtered.map((art) => (
            <button
              key={art.id}
              type="button"
              onClick={() => onOpenArticle(art)}
              className="flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-blue-50/40"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0a2a5e]">
                    <BookOpen className="h-3.5 w-3.5" />
                    {art.article_number}
                  </span>
                  <span className="text-sm font-semibold text-slate-900">
                    {art.article_title || '(제목 없음)'}
                  </span>
                  {art.review_status === 'verified' && (
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                      검수 요약
                    </span>
                  )}
                  {art.status === 'deleted' && (
                    <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                      삭제
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400">
                  {art.chapter} · p.{art.source_locator.page_start}
                </p>
                <p className="line-clamp-2 text-xs leading-relaxed text-slate-600">
                  {art.summary || art.display_text}
                </p>
              </div>
              <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-400" />
            </button>
          ))
        )}
      </div>
    </div>
  );
}
