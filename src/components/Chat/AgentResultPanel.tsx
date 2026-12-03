import { CheckCircle2, CheckSquare, Code2, ExternalLink, Info, Square, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AgentMeta } from '../../types/agent';
import { BrandMark } from '../Brand/BrandMark';

interface AgentResultPanelProps {
  agentMeta: AgentMeta;
}

const CHECKLIST_STORAGE_KEY = 'dku_agent_checklist_v1';

function loadChecklistState(key: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
    if (!raw) return {};
    const all = JSON.parse(raw) as Record<string, Record<string, boolean>>;
    return all[key] ?? {};
  } catch {
    return {};
  }
}

function saveChecklistState(key: string, map: Record<string, boolean>) {
  try {
    const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, Record<string, boolean>>) : {};
    all[key] = map;
    localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

/** Extracts a 0..4.5 GPA number from verified metric display text for lightweight SVG gauge visualization */
function extractGpaNumber(value: string): number | null {
  const m = value.match(/(\d\.\d{1,2})/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 0 && n <= 5.0 ? n : null;
}

export function AgentResultPanel({ agentMeta }: AgentResultPanelProps) {
  const card = agentMeta.interactiveCard;
  const storageKey = `${agentMeta.goal}::${card?.title ?? 'default'}`;

  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() =>
    loadChecklistState(storageKey)
  );
  const [showDevMode, setShowDevMode] = useState(false);

  useEffect(() => {
    setCheckedMap(loadChecklistState(storageKey));
  }, [storageKey]);

  const toggleItem = (id: string) => {
    setCheckedMap((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      saveChecklistState(storageKey, next);
      return next;
    });
  };

  const executedVisibleSteps = agentMeta.executedSteps.filter(
    (s) => s.status === 'completed' || s.status === 'failed' || s.status === 'blocked'
  );

  const actionItems = card?.actionItems ?? [];
  const completedCount = actionItems.filter((i) => checkedMap[i.id]).length;
  const progressPct =
    actionItems.length > 0 ? Math.round((completedCount / actionItems.length) * 100) : 0;

  return (
    <div className="space-y-3">
      {/* 1. Concise actual execution trace pills (only genuinely executed steps) */}
      {executedVisibleSteps.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
          {executedVisibleSteps.map((step) => (
            <span
              key={step.stepId}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium ${
                step.status === 'completed'
                  ? 'bg-[var(--accent-tint)] text-[var(--primary)]'
                  : 'bg-rose-50 text-rose-700'
              }`}
            >
              {step.status === 'completed' ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent)]" />
              ) : (
                <XCircle className="h-3.5 w-3.5 text-rose-600" />
              )}
              {step.label}
            </span>
          ))}
        </div>
      )}

      {/* 2. Interactive Calculation / Comparison / Action Plan Card */}
      {card && (
        <div className="space-y-3.5 rounded-2xl border border-[#dbeafe] bg-[#f8fbff] p-4 shadow-2xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <BrandMark
                variant={
                  card.kind === 'gpa_analysis' || card.kind === 'retake_vs_withdrawal'
                    ? 'study'
                    : 'guide'
                }
                size={40}
                className="shrink-0"
              />
              <div>
                <div className="text-[12px] font-bold tracking-wide text-[var(--accent)]">
                  {card.title}
                </div>
                <div className="mt-0.5 text-[16px] font-bold text-[var(--primary)]">
                  {card.headline}
                </div>
              </div>
            </div>

            {actionItems.length > 0 && (
              <div className="rounded-full bg-white px-3 py-1 text-[12px] font-semibold text-[var(--primary)] ring-1 ring-[#dbeafe]">
                진행률 {completedCount}/{actionItems.length} ({progressPct}%)
              </div>
            )}
          </div>

          {/* Checklist Progress Bar */}
          {actionItems.length > 0 && (
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#dbeafe]" aria-hidden="true">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}

          {/* Emphasized Calculation Metrics + Lightweight 4.5-Scale SVG Gauge */}
          {card.metrics && card.metrics.length > 0 && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {card.metrics.map((m) => {
                const gpaVal =
                  card.kind === 'gpa_analysis' || card.kind === 'retake_vs_withdrawal'
                    ? extractGpaNumber(m.value)
                    : null;
                const barWidth =
                  gpaVal !== null ? Math.min(100, Math.round((gpaVal / 4.5) * 100)) : null;

                return (
                  <div
                    key={m.label}
                    className={`rounded-xl border px-3.5 py-3 ${
                      m.highlight
                        ? 'border-[var(--accent)] bg-white shadow-xs'
                        : 'border-[var(--border)] bg-white/85'
                    }`}
                  >
                    <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                      {m.label}
                    </div>
                    <div
                      className={`mt-1 font-bold tracking-tight ${
                        m.highlight
                          ? 'text-[22px] text-[var(--accent)] sm:text-[24px]'
                          : 'text-[17px] text-[var(--text-primary)]'
                      }`}
                    >
                      {m.value}
                    </div>
                    {barWidth !== null && (
                      <svg
                        className="mt-2 h-1.5 w-full"
                        viewBox="0 0 100 6"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        <rect width="100" height="6" rx="3" fill="#E2E8F0" />
                        <rect
                          width={barWidth}
                          height="6"
                          rx="3"
                          fill={gpaVal && gpaVal > 4.5 ? '#DC2626' : m.highlight ? '#2563EB' : '#102E60'}
                        />
                      </svg>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Checkable Action Plan Items (persisted in localStorage) */}
          {actionItems.length > 0 && (
            <ul className="space-y-2">
              {actionItems.map((item) => {
                const isChecked = Boolean(checkedMap[item.id]);
                return (
                  <li
                    key={item.id}
                    className={`rounded-xl border px-3.5 py-3 transition-colors duration-150 ${
                      isChecked
                        ? 'border-emerald-200 bg-emerald-50/70'
                        : 'border-[var(--border)] bg-white'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <button
                        type="button"
                        onClick={() => toggleItem(item.id)}
                        className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--primary)] hover:text-[var(--accent)]"
                        aria-label={`${item.title} 완료 체크`}
                        aria-pressed={isChecked}
                      >
                        {isChecked ? (
                          <CheckSquare className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <Square className="h-4 w-4 text-[#94a3b8]" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-[14px] font-semibold ${
                            isChecked
                              ? 'text-emerald-900 line-through'
                              : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {item.title}
                        </div>
                        <p className="mt-0.5 text-[13px] leading-relaxed text-[#475569]">
                          {item.detail}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-[12px] text-[var(--text-secondary)]">
                          {item.sourceRef && <span>근거: {item.sourceRef}</span>}
                          {item.officialUrl && (
                            <a
                              href={item.officialUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 font-semibold text-[var(--accent)] hover:underline"
                            >
                              공식 페이지
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {(card.assumptions.length > 0 || card.officialCaution) && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-[12.5px] text-amber-950">
              <div className="flex items-center gap-1 font-semibold">
                <Info className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                가정 및 공식 확인 필요 사항
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[12px]">
                {card.assumptions.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
                {card.officialCaution && <li>{card.officialCaution}</li>}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* 3. Developer Mode Trace (strictly collapsed by default so regular users never see raw JSON) */}
      <div className="pt-0.5">
        <button
          type="button"
          onClick={() => setShowDevMode((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#94a3b8] hover:text-[#475569]"
        >
          <Code2 className="h-3 w-3" />
          {showDevMode ? '개발자 실행 로그 닫기' : '개발자 실행 로그 보기'}
        </button>

        {showDevMode && (
          <div className="mt-2 overflow-x-auto rounded-lg border border-[var(--border)] bg-[#0f172a] p-3 font-mono text-[11px] text-slate-200">
            <div className="mb-1.5 text-slate-400">
              goal={agentMeta.goal} | planner={agentMeta.plannerSource} | status=
              {agentMeta.executionStatus} | total={agentMeta.totalLatencyMs}ms
            </div>
            {agentMeta.executedSteps.map((s) => (
              <div key={s.stepId} className="mb-2 border-t border-slate-700 pt-1.5">
                <div className="text-sky-300">
                  [{s.status}] {s.toolId} ({s.latencyMs}ms)
                </div>
                <div className="text-slate-300">in: {JSON.stringify(s.input)}</div>
                {s.error && <div className="text-rose-400">err: {s.error}</div>}
                {s.evidenceIds.length > 0 && (
                  <div className="text-emerald-300">evidence: {s.evidenceIds.join(', ')}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
