import { useMemo } from 'react';
import { Calendar, Download, ExternalLink } from 'lucide-react';
import { downloadIcsFile } from '../services/icsExport';
import type { CampusOption, LifeItem } from '../types/life';

interface CalendarPageProps {
  items: LifeItem[];
  campus: CampusOption;
}

function computeDDay(isoDate: string): { label: string; days: number } {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${isoDate}T00:00:00`);
  const diff = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diff === 0) return { label: 'D-Day', days: 0 };
  if (diff > 0) return { label: `D-${diff}`, days: diff };
  return { label: `D+${Math.abs(diff)}`, days: diff };
}

export function CalendarPage({ items, campus }: CalendarPageProps) {
  const events = useMemo(() => {
    return items
      .filter((it) => it.type === 'academic_event')
      .filter((it) => campus === 'both' || it.campus === 'both' || it.campus === campus)
      .sort((a, b) => (a.event_date || '').localeCompare(b.event_date || ''));
  }, [items, campus]);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-[#0a2a5e]">
            <Calendar className="h-5 w-5" />
            공식 학사일정 & D-Day
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            확인된 공식 학사일정을 D-Day로 안내하며, 구글·애플·아웃룩 캘린더용{' '}
            <code>.ics</code> 파일로 내보낼 수 있습니다.
          </p>
        </div>

        <button
          type="button"
          onClick={() => downloadIcsFile(events)}
          disabled={events.length === 0}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0a2a5e] px-4 py-2 text-xs font-semibold text-white hover:bg-[#14499b] disabled:bg-slate-300"
        >
          <Download className="h-3.5 w-3.5" />
          캘린더 (.ics) 내보내기
        </button>
      </div>

      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
        실시간 변경되는 세부 수강신청 시간대 및 추가 일정은{' '}
        <a
          href="https://www.dankook.ac.kr/"
          target="_blank"
          rel="noopener noreferrer"
          className="font-bold underline"
        >
          단국대학교 홈페이지 일반공지·학사일정
        </a>
        에서 최종 확인하시기 바랍니다.
      </div>

      <div className="space-y-3">
        {events.map((ev) => {
          const dt = ev.event_date || ev.effective_date || '';
          const dday = dt ? computeDDay(dt) : null;
          return (
            <div
              key={ev.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono font-bold text-[#14499b]">{dt}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    {ev.campus === 'both' ? '죽전·천안 공통' : ev.campus === 'jukjeon' ? '죽전' : '천안'}
                  </span>
                </div>
                <h2 className="text-sm font-bold text-slate-900">{ev.title}</h2>
                <p className="text-xs text-slate-600">{ev.summary}</p>
              </div>

              <div className="flex items-center gap-2">
                {dday && (
                  <span
                    className={`rounded-xl px-3 py-1.5 text-xs font-extrabold ${
                      dday.days >= 0
                        ? 'bg-[#0a2a5e] text-white'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {dday.label}
                  </span>
                )}
                <a
                  href={ev.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  출처
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
