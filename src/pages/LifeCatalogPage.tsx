import { useMemo, useState } from 'react';
import { Bookmark, Search } from 'lucide-react';
import { LifeItemCard } from '../components/Life/LifeItemCard';
import {
  USER_ROLE_LABELS,
  type LifeItem,
  type LifeItemType,
  type UserProfile,
} from '../types/life';
import type { Article } from '../types/regulation';

interface LifeCatalogPageProps {
  title: string;
  description: string;
  types: LifeItemType[];
  items: LifeItem[];
  profile: UserProfile;
  favoriteIds: string[];
  onToggleFavorite: (id: string) => void;
  articleMap: Map<string, Article>;
  onOpenArticle: (article: Article) => void;
}

export function LifeCatalogPage({
  title,
  description,
  types,
  items,
  profile,
  favoriteIds,
  onToggleFavorite,
  articleMap,
  onOpenArticle,
}: LifeCatalogPageProps) {
  const [query, setQuery] = useState('');
  const [onlyForMyRole, setOnlyForMyRole] = useState(false);
  const [onlyFavorites, setOnlyFavorites] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (!types.includes(it.type)) return false;
      if (onlyForMyRole && !it.audience.includes(profile.role)) return false;
      if (
        profile.campus !== 'both' &&
        it.campus !== 'both' &&
        it.campus !== profile.campus
      ) {
        return false;
      }
      if (onlyFavorites && !favoriteIds.includes(it.id)) return false;
      if (!q) return true;
      return (
        it.title.toLowerCase().includes(q) ||
        it.summary.toLowerCase().includes(q) ||
        it.keywords.some((k) => k.toLowerCase().includes(q)) ||
        it.synonyms.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [items, types, onlyForMyRole, profile, onlyFavorites, favoriteIds, query]);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:px-6">
      <div>
        <h1 className="text-[24px] font-bold text-[#102e60] sm:text-[28px]">{title}</h1>
        <p className="mt-1.5 text-[15px] leading-relaxed text-[#64748b]">{description}</p>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="키워드로 검색 (예: MS 365, 휴학, 장학금, 증명서…)"
            className="min-h-[44px] w-full rounded-xl border border-[#e2e8f0] bg-[#f5f7fa] py-2 pr-3 pl-9 text-[15px] text-[#172033] focus:border-[#2563eb] focus:bg-white focus:outline-none"
          />
        </div>

        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={onlyForMyRole}
            onChange={(e) => setOnlyForMyRole(e.target.checked)}
          />
          {USER_ROLE_LABELS[profile.role]} 대상만
        </label>

        <button
          type="button"
          onClick={() => setOnlyFavorites((v) => !v)}
          className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
            onlyFavorites
              ? 'bg-amber-100 text-amber-900'
              : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Bookmark className={`h-3.5 w-3.5 ${onlyFavorites ? 'fill-current' : ''}`} />
          즐겨찾기만
        </button>
      </div>

      {/* Results */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          조건에 일치하는 안내 항목이 없습니다. 필터를 해제해 보세요.
        </div>
      ) : (
        <div className="grid gap-3.5">
          {filtered.map((item) => (
            <LifeItemCard
              key={item.id}
              item={item}
              isFavorite={favoriteIds.includes(item.id)}
              onToggleFavorite={onToggleFavorite}
              articleMap={articleMap}
              onOpenArticle={onOpenArticle}
            />
          ))}
        </div>
      )}
    </div>
  );
}
