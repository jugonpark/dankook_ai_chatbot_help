import { ExternalLink, FileText, Link2, X } from 'lucide-react';
import type { Article, TableRecord } from '../../types/regulation';

interface ArticleModalProps {
  article: Article | null;
  tables: TableRecord[];
  articleMap: Map<string, Article>;
  onClose: () => void;
  onSelectArticle: (article: Article) => void;
}

export function ArticleModal({
  article,
  tables,
  articleMap,
  onClose,
  onSelectArticle,
}: ArticleModalProps) {
  if (!article) return null;

  const linkedTables = tables.filter((t) => article.tables.includes(t.id));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${article.regulation_name} ${article.article_number}`}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div>
            <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="rounded bg-[#0a2a5e] px-2 py-0.5 font-semibold text-white">
                {article.regulation_id} · {article.regulation_name}
              </span>
              <span className="rounded bg-blue-50 px-2 py-0.5 font-medium text-[#14499b]">
                {article.audience === 'undergraduate' ? '학부' : '대학원'}
              </span>
              {article.status === 'deleted' && (
                <span className="rounded bg-rose-100 px-2 py-0.5 font-semibold text-rose-700">
                  삭제 조항
                </span>
              )}
            </div>
            <h2 className="text-lg font-bold text-slate-900">
              {article.article_number} ({article.article_title})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {article.chapter}
              {article.section ? ` › ${article.section}` : ''} · 개정일 {article.revision_date}
              {article.effective_date ? ` · 시행일 ${article.effective_date}` : ''} · 원문 p.
              {article.source_locator.page_start}
              {article.source_locator.page_end !== article.source_locator.page_start
                ? `–${article.source_locator.page_end}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
            aria-label="닫기"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 overflow-y-auto px-5 py-4 text-sm">
          {article.review_status === 'verified' && article.summary && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5">
              <p className="mb-1 text-xs font-bold text-[#0a2a5e]">검수 요약</p>
              <p className="leading-relaxed text-slate-800">{article.summary}</p>
            </div>
          )}

          <div>
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-600">
              <FileText className="h-3.5 w-3.5" />
              조항 원문
            </h3>
            <div className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-800">
              {article.display_text || article.original_text}
            </div>
          </div>

          {linkedTables.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold text-slate-600">관련 표 데이터</h3>
              {linkedTables.map((tbl) => (
                <div key={tbl.id} className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="bg-slate-100 text-slate-700">
                      <tr>
                        {tbl.headers.map((h, i) => (
                          <th key={i} className="border-b border-slate-200 px-2.5 py-2 font-semibold">
                            {h || '-'}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {tbl.rows.slice(0, 12).map((row, ri) => (
                        <tr key={ri} className="border-b border-slate-100 last:border-0">
                          {row.map((cell, ci) => (
                            <td key={ci} className="px-2.5 py-1.5 text-slate-700">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}

          {article.related_articles.length > 0 && (
            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-600">
                <Link2 className="h-3.5 w-3.5" />
                관련 조항
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {article.related_articles.slice(0, 6).map((rel) => {
                  const target = articleMap.get(rel.target_id);
                  if (!target) return null;
                  return (
                    <button
                      key={rel.target_id}
                      type="button"
                      onClick={() => onSelectArticle(target)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 hover:border-[#14499b] hover:text-[#0a2a5e]"
                    >
                      <span className="mr-1 text-[10px] font-semibold text-[#14499b]">
                        {rel.type === 'direct_reference'
                          ? '직접참조'
                          : rel.type === 'regulation_pair'
                            ? '학칙·세칙'
                            : '관련주제'}
                      </span>
                      {target.regulation_name} {target.article_number}({target.article_title})
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {article.external_references.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <span className="font-semibold">미포함 외부 규정 참조:</span>{' '}
              {article.external_references.join(', ')}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs">
          <span className="text-slate-500">출처: 단국대학교 규정관리시스템</span>
          <a
            href={article.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-[#14499b] hover:underline"
          >
            공식 원문 시스템 바로가기
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
