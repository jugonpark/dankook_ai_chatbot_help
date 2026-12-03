import { useMemo, useState } from 'react';
import { ExternalLink, History } from 'lucide-react';
import type { AddendumRecord } from '../types/life';

interface RevisionsPageProps {
  addenda: AddendumRecord[];
}

export function RevisionsPage({ addenda }: RevisionsPageProps) {
  const [regFilter, setRegFilter] = useState<string>('ALL');

  const filtered = useMemo(() => {
    if (regFilter === 'ALL') return addenda;
    return addenda.filter((a) => a.regulation_id === regFilter);
  }, [addenda, regFilter]);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-[#0a2a5e]">
          <History className="h-5 w-5" />
          학칙 개정사항 (최근 부칙 이력)
        </h1>
        <p className="mt-1 text-xs text-slate-600">
          등록된 4개 공식 규정 PDF의 실제 부칙(2024~2026년)을 추출하여 시행일과 적용례를 최신순으로
          제공합니다. (개정 전·후 조문 1:1 Diff는 과거 버전 원본 PDF 확보 시 추가 지원 예정)
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {[
          { id: 'ALL', label: `전체 (${addenda.length})` },
          { id: '2-1-1', label: '학칙 (2-1-1)' },
          { id: '2-1-2', label: '학칙 시행세칙 (2-1-2)' },
          { id: '2-1-3', label: '대학원 학칙 (2-1-3)' },
          { id: '2-1-4', label: '대학원 학칙 시행세칙 (2-1-4)' },
        ].map((btn) => (
          <button
            key={btn.id}
            type="button"
            onClick={() => setRegFilter(btn.id)}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              regFilter === btn.id
                ? 'bg-[#0a2a5e] text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:border-[#14499b]'
            }`}
          >
            {btn.label}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {filtered.map((item) => (
          <article
            key={item.id}
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="rounded bg-[#0a2a5e] px-2 py-0.5 font-semibold text-white">
                  {item.regulation_name} ({item.regulation_id})
                </span>
                <span className="font-mono font-bold text-[#14499b]">{item.date}</span>
                <span className="text-slate-400">p.{item.page_start}</span>
              </div>
              <a
                href={item.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#14499b] hover:underline"
              >
                규정관리시스템
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <p className="mt-2 text-xs leading-relaxed whitespace-pre-wrap text-slate-700">
              {item.text}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}
