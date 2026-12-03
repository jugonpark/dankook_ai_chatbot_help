import { CheckCircle2, CheckSquare, Code2, ExternalLink, Info, Square, XCircle } from 'lucide-react';
import { useState } from 'react';
import type { AgentMeta } from '../../types/agent';

interface AgentResultPanelProps {
  agentMeta: AgentMeta;
}

export function AgentResultPanel({ agentMeta }: AgentResultPanelProps) {
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>({});
  const [showDevMode, setShowDevMode] = useState(false);

  const toggleItem = (id: string) => {
    setCheckedMap((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const executedVisibleSteps = agentMeta.executedSteps.filter(
    (s) => s.status === 'completed' || s.status === 'failed' || s.status === 'blocked'
  );

  const card = agentMeta.interactiveCard;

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
                  ? 'bg-[#eef4ff] text-[#102e60]'
                  : 'bg-rose-50 text-rose-700'
              }`}
            >
              {step.status === 'completed' ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-[#2563eb]" />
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
        <div className="rounded-xl border border-[#dbeafe] bg-[#f8fbff] p-4 space-y-3">
          <div>
            <div className="text-[12px] font-bold uppercase tracking-wide text-[#2563eb]">
              {card.title}
            </div>
            <div className="mt-0.5 text-[15px] font-bold text-[#102e60]">{card.headline}</div>
          </div>

          {card.metrics && card.metrics.length > 0 && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {card.metrics.map((m) => (
                <div
                  key={m.label}
                  className={`rounded-lg border px-3 py-2 ${
                    m.highlight
                      ? 'border-[#2563eb] bg-white shadow-2xs'
                      : 'border-[#e2e8f0] bg-white/80'
                  }`}
                >
                  <div className="text-[11px] text-[#64748b]">{m.label}</div>
                  <div
                    className={`mt-0.5 text-[14px] font-bold ${
                      m.highlight ? 'text-[#2563eb]' : 'text-[#172033]'
                    }`}
                  >
                    {m.value}
                  </div>
                </div>
              ))}
            </div>
          )}

          {card.actionItems && card.actionItems.length > 0 && (
            <ul className="space-y-2">
              {card.actionItems.map((item) => {
                const isChecked = Boolean(checkedMap[item.id]);
                return (
                  <li
                    key={item.id}
                    className={`rounded-lg border px-3 py-2.5 transition-colors ${
                      isChecked
                        ? 'border-emerald-200 bg-emerald-50/60'
                        : 'border-[#e2e8f0] bg-white'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <button
                        type="button"
                        onClick={() => toggleItem(item.id)}
                        className="mt-0.5 shrink-0 text-[#102e60] hover:text-[#2563eb]"
                        aria-label={`${item.title} 완료 체크`}
                      >
                        {isChecked ? (
                          <CheckSquare className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <Square className="h-4 w-4 text-[#94a3b8]" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-[13px] font-semibold ${
                            isChecked ? 'text-emerald-900 line-through' : 'text-[#172033]'
                          }`}
                        >
                          {item.title}
                        </div>
                        <p className="mt-0.5 text-[12px] leading-relaxed text-[#475569]">
                          {item.detail}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#64748b]">
                          {item.sourceRef && <span>근거: {item.sourceRef}</span>}
                          {item.officialUrl && (
                            <a
                              href={item.officialUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 font-semibold text-[#2563eb] hover:underline"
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
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-[12px] text-amber-950">
              <div className="flex items-center gap-1 font-semibold">
                <Info className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                가정 및 공식 확인 필요 사항
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11.5px]">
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
          <div className="mt-2 overflow-x-auto rounded-lg border border-[#e2e8f0] bg-[#0f172a] p-3 font-mono text-[11px] text-slate-200">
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
