import { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Link2,
  Sparkles,
} from 'lucide-react';
import type { Article, AudienceScope, StructuredAnswer } from '../../types/regulation';
import { LIFE_TYPE_LABELS } from '../../types/life';

interface AnswerCardProps {
  answer: StructuredAnswer;
  onOpenArticle: (article: Article) => void;
  onAskQuestion: (question: string) => void;
  onSwitchScope: (scope: AudienceScope) => void;
}

export function AnswerCard({
  answer,
  onOpenArticle,
  onAskQuestion,
  onSwitchScope,
}: AnswerCardProps) {
  const [showOriginal, setShowOriginal] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const primary = answer.primaryArticle;
    const lines = [
      `[단국學칙 AI 검색 결과]`,
      `질문: ${answer.query}`,
      `핵심 답변: ${answer.coreAnswer}`,
      primary
        ? `근거 조항: ${primary.regulation_name} (${primary.regulation_id}) ${primary.article_number}(${primary.article_title}) | 개정일 ${primary.revision_date}`
        : '',
      `공식 출처: ${answer.officialSourceUrl}`,
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard errors in restricted contexts
    }
  };

  const lifeHits = answer.lifeItems ?? [];

  if (!answer.isGrounded || !answer.primaryArticle) {
    if (lifeHits.length > 0) {
      return (
        <div className="space-y-3 rounded-2xl border border-blue-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="rounded bg-blue-50 px-2 py-0.5 font-bold text-[#14499b]">
                학교 안내 · 혜택 검색 결과
              </span>
              <span className="text-slate-500">
                (공식 학칙 조항 대신 단국대학교 공식 안내·서비스 정보를 찾았습니다)
              </span>
            </div>
            <span className="text-[11px] text-slate-400">{answer.latencyMs}ms</span>
          </div>

          <div className="space-y-2.5">
            {lifeHits.map(({ item }) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-[#0a2a5e] px-2 py-0.5 text-[10px] font-bold text-white">
                      {LIFE_TYPE_LABELS[item.type]}
                    </span>
                    <span className="text-sm font-bold text-slate-900">{item.title}</span>
                  </div>
                  <a
                    href={item.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#14499b] hover:underline"
                  >
                    공식 페이지
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <p className="mt-1.5 leading-relaxed text-slate-700">{item.summary}</p>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  비용: {item.cost} · 담당: {item.department} · 확인일: {item.last_verified_at}
                </p>
              </div>
            ))}
          </div>
        </div>
      );
    }

    return (
      <div className="rounded-2xl border border-amber-200 bg-white p-4 shadow-xs">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div className="space-y-2.5 text-sm">
            <p className="font-semibold text-slate-900">{answer.coreAnswer}</p>
            <ul className="list-disc space-y-1 pl-4 text-xs text-slate-600">
              {answer.additionalNotes.map((note, i) => (
                <li key={i}>{note}</li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <a
                href={answer.officialSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-[#0a2a5e] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#14499b]"
              >
                규정관리시스템 바로가기
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            {answer.suggestedQuestions.length > 0 && (
              <div className="pt-2">
                <p className="mb-1.5 text-xs font-semibold text-slate-500">이런 질문은 어떠세요?</p>
                <div className="flex flex-wrap gap-1.5">
                  {answer.suggestedQuestions.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => onAskQuestion(q)}
                      className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-700 hover:border-[#14499b] hover:text-[#0a2a5e]"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const primary = answer.primaryArticle;

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
      {/* Top meta strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="rounded-md bg-[#0a2a5e] px-2 py-0.5 font-semibold text-white">
            {primary.regulation_name} {primary.article_number}
          </span>
          <span className="font-semibold text-slate-800">{primary.article_title}</span>
          <span className="rounded bg-blue-50 px-2 py-0.5 font-medium text-[#14499b]">
            {answer.audienceLabel}
          </span>
          {primary.review_status === 'verified' ? (
            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
              <CheckCircle2 className="h-3 w-3" />
              검수 요약
            </span>
          ) : (
            <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-600">
              원문 기반
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <span>
            {answer.mode === 'hybrid' ? 'AI 하이브리드' : '키워드'} · {answer.latencyMs}ms
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-slate-600 hover:bg-slate-50"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
            {copied ? '복사됨' : '답변 복사'}
          </button>
        </div>
      </div>

      {/* 1. Core Answer */}
      <div className="rounded-xl border border-blue-100 bg-[#e8f1fb]/60 p-3.5">
        <div className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#0a2a5e]">
          <Sparkles className="h-3.5 w-3.5" />
          핵심 답변
        </div>
        <p className="text-sm leading-relaxed font-medium text-slate-900">{answer.coreAnswer}</p>
      </div>

      {/* Scope clarification prompt if needed */}
      {answer.needsScopeClarification && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-950">
          <span>학부와 대학원 규정이 다를 수 있습니다. 해당 과정을 선택해 다시 확인해 보세요.</span>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => onSwitchScope('undergraduate')}
              className="rounded-lg bg-white px-2.5 py-1 font-semibold text-[#0a2a5e] shadow-xs hover:bg-blue-50"
            >
              학부생 기준
            </button>
            <button
              type="button"
              onClick={() => onSwitchScope('graduate')}
              className="rounded-lg bg-white px-2.5 py-1 font-semibold text-[#0a2a5e] shadow-xs hover:bg-blue-50"
            >
              대학원생 기준
            </button>
          </div>
        </div>
      )}

      {/* 2. Conditions & Exceptions */}
      {(answer.conditions.length > 0 || answer.exceptions.length > 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {answer.conditions.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <h4 className="mb-2 text-xs font-bold text-slate-800">세부 조건 및 기준</h4>
              <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-700">
                {answer.conditions.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>
          )}
          {answer.exceptions.length > 0 && (
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/60 p-3.5">
              <h4 className="mb-2 text-xs font-bold text-amber-900">예외사항 및 주의점</h4>
              <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-amber-950">
                {answer.exceptions.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* 3. Inline structured tables if present */}
      {answer.tables.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-bold text-slate-700">조항 내 기준표</h4>
          {answer.tables.slice(0, 1).map((tbl) => (
            <div key={tbl.id} className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    {tbl.headers.map((h, i) => (
                      <th key={i} className="border-b border-slate-200 px-2.5 py-1.5 font-semibold">
                        {h || '-'}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tbl.rows.slice(0, 8).map((row, ri) => (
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

      {/* 4. Expandable Verbatim Original Text */}
      <div className="rounded-xl border border-slate-200">
        <button
          type="button"
          onClick={() => setShowOriginal((v) => !v)}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <span className="flex items-center gap-1.5">
            <BookOpen className="h-3.5 w-3.5 text-[#14499b]" />
            원문 펼쳐보기 ({primary.regulation_name} {primary.article_number}, p.
            {primary.source_locator.page_start})
          </span>
          {showOriginal ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {showOriginal && (
          <div className="border-t border-slate-200 bg-slate-50 px-3.5 py-3 text-xs leading-relaxed whitespace-pre-wrap text-slate-800">
            {primary.display_text || primary.original_text}
          </div>
        )}
      </div>

      {/* 5. Secondary candidates & Related Articles */}
      {(answer.secondaryArticles.length > 0 || answer.relatedArticles.length > 0) && (
        <div className="space-y-2 pt-1">
          <h4 className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
            <Link2 className="h-3.5 w-3.5 text-[#14499b]" />
            함께 확인하면 좋은 관련 조항
          </h4>
          <div className="flex flex-wrap gap-1.5">
            {answer.secondaryArticles.map((art) => (
              <button
                key={art.id}
                type="button"
                onClick={() => onOpenArticle(art)}
                className="rounded-lg border border-blue-200 bg-blue-50/50 px-2.5 py-1.5 text-left text-xs text-slate-800 hover:border-[#14499b] hover:bg-blue-50"
              >
                <span className="mr-1 text-[10px] font-bold text-[#14499b]">검색후보</span>
                {art.regulation_name} {art.article_number}({art.article_title})
              </button>
            ))}
            {answer.relatedArticles.map(({ article, type }) => (
              <button
                key={article.id}
                type="button"
                onClick={() => onOpenArticle(article)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left text-xs text-slate-700 hover:border-[#14499b] hover:text-[#0a2a5e]"
              >
                <span className="mr-1 text-[10px] font-semibold text-slate-500">
                  {type === 'direct_reference'
                    ? '직접참조'
                    : type === 'regulation_pair'
                      ? '학칙·세칙'
                      : '관련주제'}
                </span>
                {article.regulation_name} {article.article_number}({article.article_title})
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 6. Related Campus Life Guides / Benefits (Unified Search) */}
      {lifeHits.length > 0 && (
        <div className="space-y-2 rounded-xl border border-blue-100 bg-blue-50/40 p-3.5">
          <h4 className="text-xs font-bold text-[#0a2a5e]">
            함께 확인하는 학교 안내 · 신청 가이드 · 혜택 (일반 안내)
          </h4>
          <div className="grid gap-2 sm:grid-cols-2">
            {lifeHits.slice(0, 2).map(({ item }) => (
              <a
                key={item.id}
                href={item.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl border border-blue-200/70 bg-white p-3 text-xs transition hover:border-[#14499b]"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-[#14499b]">
                    {LIFE_TYPE_LABELS[item.type]}
                  </span>
                  <ExternalLink className="h-3 w-3 text-slate-400" />
                </div>
                <p className="mt-1 font-bold text-slate-900">{item.title}</p>
                <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-600">{item.summary}</p>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* 7. Additional Notes */}
      {answer.additionalNotes.length > 0 && (
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600">
          {answer.additionalNotes.map((n, i) => (
            <p key={i}>• {n}</p>
          ))}
        </div>
      )}

      {/* 7. Footer: Dates & Official Source */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
        <div className="flex items-center gap-2">
          <Calendar className="h-3.5 w-3.5" />
          <span>개정일: {answer.revisionDate ?? '-'}</span>
          {answer.effectiveDate && <span>· 시행일: {answer.effectiveDate}</span>}
          <span>· 규정번호 {primary.regulation_id}</span>
        </div>
        <a
          href={answer.officialSourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-[#14499b] hover:underline"
        >
          공식 규정관리시스템
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      {/* 8. Follow-up Questions */}
      {answer.suggestedQuestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[11px] font-semibold text-slate-400">관련 질문:</span>
          {answer.suggestedQuestions.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => onAskQuestion(q)}
              className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700 hover:border-[#14499b] hover:bg-blue-50 hover:text-[#0a2a5e]"
            >
              {q}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
