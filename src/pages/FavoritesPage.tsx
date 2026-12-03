import { Bookmark, BookOpen } from 'lucide-react';
import { LifeItemCard } from '../components/Life/LifeItemCard';
import type { LifeItem } from '../types/life';
import type { Article } from '../types/regulation';

interface FavoritesPageProps {
  favoriteIds: string[];
  articles: Article[];
  lifeItems: LifeItem[];
  articleMap: Map<string, Article>;
  onToggleFavorite: (id: string) => void;
  onOpenArticle: (article: Article) => void;
}

export function FavoritesPage({
  favoriteIds,
  articles,
  lifeItems,
  articleMap,
  onToggleFavorite,
  onOpenArticle,
}: FavoritesPageProps) {
  const savedArticles = articles.filter((a) => favoriteIds.includes(a.id));
  const savedLife = lifeItems.filter((l) => favoriteIds.includes(l.id));

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:px-6">
      <div>
        <h1 className="flex items-center gap-2 text-[24px] font-bold text-[#102e60] sm:text-[28px]">
          <Bookmark className="h-6 w-6" />
          즐겨찾기
        </h1>
        <p className="mt-1 text-[14px] text-[#64748b]">
          저장한 공식 학칙 조항과 학교 안내 항목은 이 브라우저에만 보관됩니다.
        </p>
      </div>

      {savedArticles.length === 0 && savedLife.length === 0 ? (
        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-10 text-center">
          <p className="text-[16px] font-semibold text-[#172033]">저장된 즐겨찾기가 없습니다.</p>
          <p className="mt-1.5 text-[14px] text-[#64748b]">
            챗봇 답변이나 학교 혜택·학사행정 가이드에서 북마크 아이콘을 눌러 저장해 보세요.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {savedArticles.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-[16px] font-bold text-[#102e60]">
                저장한 공식 학칙 ({savedArticles.length})
              </h2>
              <div className="space-y-2.5">
                {savedArticles.map((art) => (
                  <div
                    key={art.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-[#e2e8f0] bg-white p-4"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenArticle(art)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-2 text-[13px] font-semibold text-[#102e60]">
                        <BookOpen className="h-4 w-4" />
                        <span>
                          {art.regulation_name} {art.article_number} ({art.article_title})
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[14px] text-[#64748b]">
                        {art.summary || art.display_text}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(art.id)}
                      aria-label="즐겨찾기 해제"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-500 hover:bg-amber-100"
                    >
                      <Bookmark className="h-4 w-4 fill-current" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {savedLife.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-[16px] font-bold text-[#102e60]">
                저장한 학교 혜택 · 안내 ({savedLife.length})
              </h2>
              <div className="space-y-3">
                {savedLife.map((item) => (
                  <LifeItemCard
                    key={item.id}
                    item={item}
                    isFavorite
                    onToggleFavorite={onToggleFavorite}
                    articleMap={articleMap}
                    onOpenArticle={onOpenArticle}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
