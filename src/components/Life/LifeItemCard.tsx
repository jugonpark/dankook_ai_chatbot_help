import { useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileCheck,
  MapPin,
} from 'lucide-react';
import {
  isLifeItemExpired,
  LIFE_TYPE_LABELS,
  USER_ROLE_LABELS,
  type LifeItem,
} from '../../types/life';
import type { Article } from '../../types/regulation';

interface LifeItemCardProps {
  item: LifeItem;
  isFavorite?: boolean;
  onToggleFavorite?: (id: string) => void;
  articleMap?: Map<string, Article>;
  onOpenArticle?: (article: Article) => void;
  defaultExpanded?: boolean;
}

export function LifeItemCard({
  item,
  isFavorite = false,
  onToggleFavorite,
  articleMap,
  onOpenArticle,
  defaultExpanded = false,
}: LifeItemCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const expired = isLifeItemExpired(item);
  const relatedRegulations = (item.related_ids || [])
    .map((id) => articleMap?.get(id))
    .filter((a): a is Article => Boolean(a));

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-blue-200 sm:p-5">
      {/* Header row */}
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="rounded-md bg-blue-50 px-2 py-0.5 font-bold text-[#14499b]">
              {LIFE_TYPE_LABELS[item.type]}
            </span>
            <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-600">
              <MapPin className="mr-0.5 inline h-3 w-3" />
              {item.campus === 'both' ? '죽전·천안 공통' : item.campus === 'jukjeon' ? '죽전' : '천안'}
            </span>
            {item.type === 'student_benefit' && (
              <span
                className={`rounded px-2 py-0.5 font-semibold ${
                  item.post_graduation_available
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {item.post_graduation_available ? '졸업 후 이용 가능' : '재학 중 전용'}
              </span>
            )}
            {item.review_status === 'verified' && (
              <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                <CheckCircle2 className="h-3 w-3" />
                공식 확인
              </span>
            )}
            {expired && (
              <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                <AlertTriangle className="h-3 w-3" />
                갱신 확인 필요
              </span>
            )}
          </div>
          <h3 className="text-base font-bold text-slate-900">{item.title}</h3>
        </div>

        {onToggleFavorite && (
          <button
            type="button"
            onClick={() => onToggleFavorite(item.id)}
            aria-label={isFavorite ? '즐겨찾기 해제' : '즐겨찾기 추가'}
            className={`rounded-lg p-1.5 transition ${
              isFavorite
                ? 'bg-amber-50 text-amber-500'
                : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
            }`}
          >
            <Bookmark className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />
          </button>
        )}
      </div>

      {/* Summary */}
      <p className="mt-2 text-sm leading-relaxed text-slate-700">{item.summary}</p>

      {/* Quick key-value strip */}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
        <span>
          <strong className="text-slate-700">비용:</strong> {item.cost}
        </span>
        <span>
          <strong className="text-slate-700">담당:</strong> {item.department}
        </span>
        <span>
          <strong className="text-slate-700">대상:</strong>{' '}
          {item.audience.map((r) => USER_ROLE_LABELS[r]).join('·')}
        </span>
      </div>

      {/* Expandable details */}
      <div className="mt-3 border-t border-slate-100 pt-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#14499b] hover:underline"
          >
            {expanded ? '세부 절차·조건 접기' : '신청 방법·조건·주의사항 보기'}
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          <a
            href={item.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-lg bg-[#0a2a5e] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#14499b]"
          >
            공식 페이지 바로가기
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        {expanded && (
          <div className="mt-3 space-y-3 rounded-xl bg-slate-50 p-3.5 text-xs">
            {item.conditions.length > 0 && (
              <div>
                <h4 className="mb-1 font-bold text-slate-800">이용 자격 및 조건</h4>
                <ul className="list-disc space-y-1 pl-4 text-slate-700">
                  {item.conditions.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
            )}

            {item.required_documents.length > 0 && (
              <div>
                <h4 className="mb-1 flex items-center gap-1 font-bold text-slate-800">
                  <FileCheck className="h-3.5 w-3.5 text-[#14499b]" />
                  필요 서류
                </h4>
                <ul className="list-disc space-y-1 pl-4 text-slate-700">
                  {item.required_documents.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              </div>
            )}

            {item.application_steps.length > 0 && (
              <div>
                <h4 className="mb-1 font-bold text-slate-800">이용 / 신청 방법</h4>
                <ol className="list-decimal space-y-1 pl-4 text-slate-700">
                  {item.application_steps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ol>
              </div>
            )}

            {item.exceptions.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-amber-950">
                <h4 className="mb-1 font-bold">주의사항 및 예외</h4>
                <ul className="list-disc space-y-1 pl-4">
                  {item.exceptions.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>
            )}

            {relatedRegulations.length > 0 && onOpenArticle && (
              <div>
                <h4 className="mb-1.5 font-bold text-slate-700">근거 학칙 조항</h4>
                <div className="flex flex-wrap gap-1.5">
                  {relatedRegulations.map((art) => (
                    <button
                      key={art.id}
                      type="button"
                      onClick={() => onOpenArticle(art)}
                      className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-medium text-[#0a2a5e] hover:bg-blue-50"
                    >
                      {art.regulation_name} {art.article_number}({art.article_title})
                    </button>
                  ))}
                </div>
              </div>
            )}

            <p className="text-[11px] text-slate-400">
              정보 확인일: {item.last_verified_at}
              {item.effective_date ? ` · 적용 기준일: ${item.effective_date}` : ''}
              {item.expires_at ? ` · 유효 검토 기한: ${item.expires_at}` : ''}
            </p>
          </div>
        )}
      </div>
    </article>
  );
}
