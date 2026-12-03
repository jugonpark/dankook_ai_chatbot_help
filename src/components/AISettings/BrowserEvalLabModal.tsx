import { Download, FlaskConical, Play, Square, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AIMode, LocalLLMProgress } from '../../types/localLLM';
import type { AudienceScope, StructuredAnswer } from '../../types/regulation';

interface EvalQueryItem {
  id: string;
  category: string;
  scope: AudienceScope;
  query: string;
  expected_ids?: string[];
  expected_life_ids?: string[];
}

export interface BrowserEvalRow {
  id: string;
  category: string;
  scope: AudienceScope;
  query: string;
  mode: AIMode;
  modelId: string | null;
  usedLocalLLM: boolean;
  answerType: 'local_llm' | 'phase4_template' | 'fallback_template';
  validationPassed: boolean | null;
  fallbackTriggered: boolean;
  fallbackReason?: string;
  primaryArticleId: string | null;
  top3Hit: boolean;
  searchLatencyMs: number;
  llmLatencyMs: number;
  outputPreview: string;
}

interface BrowserEvalLabModalProps {
  open: boolean;
  onClose: () => void;
  aiMode: AIMode;
  llmProgress: LocalLLMProgress;
  onRunSingleQuery: (query: string, scope: AudienceScope) => Promise<{
    answer: StructuredAnswer;
    searchMs: number;
    llmMs: number;
  }>;
}

type SamplePreset = '10' | '20' | '100';

function pickSample(all: EvalQueryItem[], preset: SamplePreset): EvalQueryItem[] {
  if (preset === '100') return all;
  const perCategory = preset === '10' ? 1 : 2;
  const buckets = new Map<string, EvalQueryItem[]>();
  for (const item of all) {
    const arr = buckets.get(item.category) ?? [];
    if (arr.length < perCategory) {
      arr.push(item);
      buckets.set(item.category, arr);
    }
  }
  return Array.from(buckets.values()).flat();
}

export function BrowserEvalLabModal({
  open,
  onClose,
  aiMode,
  llmProgress,
  onRunSingleQuery,
}: BrowserEvalLabModalProps) {
  const [dataset, setDataset] = useState<EvalQueryItem[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [preset, setPreset] = useState<SamplePreset>('10');
  const [isRunning, setIsRunning] = useState(false);
  const [rows, setRows] = useState<BrowserEvalRow[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const abortRef = useRef(false);

  useEffect(() => {
    if (!open || dataset.length > 0) return;
    fetch(`${import.meta.env.BASE_URL}knowledge/eval_generalization_100.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: EvalQueryItem[]) => setDataset(data))
      .catch((err) => setLoadError(err instanceof Error ? err.message : String(err)));
  }, [open, dataset.length]);

  if (!open) return null;

  const isLocalReady = aiMode !== 'fast' && llmProgress.status === 'ready';

  const handleStart = async () => {
    const sample = pickSample(dataset, preset);
    if (sample.length === 0) return;
    abortRef.current = false;
    setIsRunning(true);
    setRows([]);
    setTotalCount(sample.length);
    setCurrentIdx(0);

    const collected: BrowserEvalRow[] = [];
    for (let i = 0; i < sample.length; i++) {
      if (abortRef.current) break;
      const item = sample[i];
      setCurrentIdx(i + 1);
      try {
        const { answer, searchMs, llmMs } = await onRunSingleQuery(item.query, item.scope);
        const llmMeta = answer.localLLMMeta;
        const usedLocalLLM = Boolean(llmMeta && llmMeta.usedLocalLLM);
        const fallbackTriggered = Boolean(llmMeta && llmMeta.fallbackTriggered);
        const answerType: BrowserEvalRow['answerType'] = usedLocalLLM
          ? 'local_llm'
          : fallbackTriggered
            ? 'fallback_template'
            : 'phase4_template';

        const top3Ids = [
          ...(answer.primaryArticle ? [answer.primaryArticle.id] : []),
          ...answer.secondaryArticles.map((a) => a.id),
          ...answer.hits.map((h) => h.articleId),
        ].slice(0, 3);
        const lifeIds = (answer.lifeItems ?? []).map((l) => l.item.id).slice(0, 3);

        let top3Hit = false;
        if (item.category === 'out_of_scope') {
          top3Hit = answer.conversationMeta?.policyAction === 'OUT_OF_SCOPE' || !answer.isGrounded;
        } else if (item.expected_life_ids && item.expected_life_ids.length > 0) {
          top3Hit = item.expected_life_ids.some((id) => lifeIds.includes(id));
        } else if (item.expected_ids && item.expected_ids.length > 0) {
          top3Hit = item.expected_ids.some((id) => top3Ids.includes(id));
        }

        const preview = (llmMeta?.usedLocalLLM && llmMeta.naturalExplanation
          ? llmMeta.naturalExplanation
          : answer.coreAnswer
        ).slice(0, 140);

        const row: BrowserEvalRow = {
          id: item.id,
          category: item.category,
          scope: item.scope,
          query: item.query,
          mode: aiMode,
          modelId: llmMeta?.modelId ?? llmProgress.activeModelId ?? null,
          usedLocalLLM,
          answerType,
          validationPassed: llmMeta ? llmMeta.validationPassed : null,
          fallbackTriggered,
          fallbackReason: llmMeta?.fallbackReason,
          primaryArticleId: answer.primaryArticle?.id ?? null,
          top3Hit,
          searchLatencyMs: searchMs,
          llmLatencyMs: llmMs,
          outputPreview: preview,
        };
        collected.push(row);
        setRows([...collected]);
      } catch (err) {
        const row: BrowserEvalRow = {
          id: item.id,
          category: item.category,
          scope: item.scope,
          query: item.query,
          mode: aiMode,
          modelId: llmProgress.activeModelId ?? null,
          usedLocalLLM: false,
          answerType: 'fallback_template',
          validationPassed: false,
          fallbackTriggered: true,
          fallbackReason: err instanceof Error ? err.message : String(err),
          primaryArticleId: null,
          top3Hit: false,
          searchLatencyMs: 0,
          llmLatencyMs: 0,
          outputPreview: '실행 오류',
        };
        collected.push(row);
        setRows([...collected]);
      }
    }

    setIsRunning(false);
  };

  const handleStop = () => {
    abortRef.current = true;
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      mode: aiMode,
      activeModelId: llmProgress.activeModelId ?? 'fast_mode_phase4',
      sampleSize: rows.length,
      summary: {
        top3HitRate:
          rows.length > 0
            ? Number(((rows.filter((r) => r.top3Hit).length / rows.length) * 100).toFixed(2))
            : 0,
        localLLMUsedCount: rows.filter((r) => r.usedLocalLLM).length,
        fallbackCount: rows.filter((r) => r.fallbackTriggered).length,
        avgSearchMs:
          rows.length > 0
            ? Number((rows.reduce((s, r) => s + r.searchLatencyMs, 0) / rows.length).toFixed(1))
            : 0,
        avgLlmMs:
          rows.length > 0
            ? Number((rows.reduce((s, r) => s + r.llmLatencyMs, 0) / rows.length).toFixed(1))
            : 0,
      },
      rows,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dku_eval_${aiMode}_${rows.length}q.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const llmUsedCount = rows.filter((r) => r.usedLocalLLM).length;
  const fallbackCount = rows.filter((r) => r.fallbackTriggered).length;
  const hitCount = rows.filter((r) => r.top3Hit).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="실제 브라우저 모델 비교 평가"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#e2e8f0] px-5 py-4">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-5 w-5 text-[#102e60]" />
            <div>
              <h2 className="text-[16px] font-bold text-[#172033]">
                실제 브라우저 모델 비교 평가 (Phase 5.7)
              </h2>
              <p className="text-[12px] text-[#64748b]">
                현재 활성 모드:{' '}
                <strong className="text-[#102e60]">
                  {isLocalReady
                    ? `로컬 AI (${llmProgress.activeModelId})`
                    : '빠른 대화 (Phase 4 템플릿)'}
                </strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              abortRef.current = true;
              onClose();
            }}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#f1f5f9]"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] bg-[#f8fafc] px-5 py-3">
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="font-semibold text-[#475569]">평가셋 크기:</span>
            {(['10', '20', '100'] as SamplePreset[]).map((p) => (
              <button
                key={p}
                type="button"
                disabled={isRunning}
                onClick={() => setPreset(p)}
                className={`rounded-lg border px-2.5 py-1 text-[12px] font-semibold ${
                  preset === p
                    ? 'border-[#102e60] bg-[#102e60] text-white'
                    : 'border-[#cbd5e1] bg-white text-[#475569] hover:bg-[#f1f5f9]'
                }`}
              >
                {p === '10' ? '핵심 10문항' : p === '20' ? '확장 20문항' : '전체 100문항'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {!isRunning ? (
              <button
                type="button"
                disabled={dataset.length === 0}
                onClick={handleStart}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#102e60] px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-[#0b2247] disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                실제 추론 평가 시작
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-rose-700"
              >
                <Square className="h-3.5 w-3.5" />
                중단 ({currentIdx}/{totalCount})
              </button>
            )}
            <button
              type="button"
              disabled={rows.length === 0}
              onClick={handleExportJson}
              title="내보낸 JSON은 기기에만 저장되며 외부로 전송되지 않습니다. 공유 전 개인정보 포함 여부를 확인하세요."
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#cbd5e1] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#172033] hover:bg-[#f1f5f9] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              JSON 내보내기 (로컬 저장)
            </button>
          </div>
        </div>

        {loadError && (
          <div className="bg-rose-50 px-5 py-2.5 text-[13px] text-rose-700">
            평가 데이터셋을 불러오지 못했습니다: {loadError}
          </div>
        )}

        {rows.length > 0 && (
          <div className="grid grid-cols-2 gap-2 border-b border-[#e2e8f0] bg-white px-5 py-2.5 text-[12px] sm:grid-cols-4">
            <div className="rounded-lg bg-[#f5f7fa] p-2">
              <div className="text-[#64748b]">진행 / 검색 Top-3 적중</div>
              <div className="font-bold text-[#102e60]">
                {hitCount}/{rows.length} ({Math.round((hitCount / rows.length) * 100)}%)
              </div>
            </div>
            <div className="rounded-lg bg-[#f5f7fa] p-2">
              <div className="text-[#64748b]">실제 로컬 AI 생성</div>
              <div className="font-bold text-emerald-700">
                {llmUsedCount}/{rows.length}건
              </div>
            </div>
            <div className="rounded-lg bg-[#f5f7fa] p-2">
              <div className="text-[#64748b]">검증 폴백(템플릿 전환)</div>
              <div className="font-bold text-amber-700">{fallbackCount}건</div>
            </div>
            <div className="rounded-lg bg-[#f5f7fa] p-2">
              <div className="text-[#64748b]">평균 응답시간 (검색+AI)</div>
              <div className="font-bold text-[#172033]">
                {Math.round(
                  rows.reduce((s, r) => s + r.searchLatencyMs + r.llmLatencyMs, 0) / rows.length
                )}
                ms
              </div>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-auto px-5 py-3">
          {rows.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-[#64748b]">
              <p className="font-semibold text-[#172033]">
                빠른 대화 / Qwen3.5-0.8B / Qwen3.5-2B를 동일한 독립 질문으로 직접 비교할 수 있습니다.
              </p>
              <p className="mt-1">
                AI 설정에서 원하는 모드를 활성화한 뒤 <strong>실제 추론 평가 시작</strong>을 누르면
                실제 LLM 호출 여부, 검증 결과, 폴백 여부, 응답시간이 기록됩니다.
              </p>
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-[#e2e8f0] text-[#64748b]">
                  <th className="py-2 pr-2">ID</th>
                  <th className="py-2 pr-2">질문</th>
                  <th className="py-2 pr-2">답변 유형</th>
                  <th className="py-2 pr-2">검증/폴백</th>
                  <th className="py-2 pr-2">근거</th>
                  <th className="py-2 text-right">시간</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-[#f1f5f9] align-top">
                    <td className="py-2 pr-2 font-mono font-semibold text-[#102e60]">{r.id}</td>
                    <td className="py-2 pr-2">
                      <div className="font-medium text-[#172033]">{r.query}</div>
                      <div className="mt-0.5 line-clamp-2 text-[11px] text-[#64748b]">
                        {r.outputPreview}
                      </div>
                    </td>
                    <td className="py-2 pr-2 whitespace-nowrap">
                      {r.answerType === 'local_llm' ? (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800">
                          로컬 AI
                        </span>
                      ) : r.answerType === 'fallback_template' ? (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800">
                          폴백(템플릿)
                        </span>
                      ) : (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700">
                          Phase 4 템플릿
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-2 text-[11px]">
                      {r.validationPassed === true
                        ? '통과'
                        : r.fallbackTriggered
                          ? `폴백 (${r.fallbackReason ?? '규칙'})`
                          : '미호출'}
                    </td>
                    <td className="py-2 pr-2 font-mono text-[11px]">
                      <span className={r.top3Hit ? 'text-emerald-700' : 'text-rose-600'}>
                        {r.top3Hit ? '적중' : '미적중'}
                      </span>
                      <div className="text-[#64748b]">{r.primaryArticleId ?? '-'}</div>
                    </td>
                    <td className="py-2 text-right font-mono whitespace-nowrap">
                      {r.searchLatencyMs + r.llmLatencyMs}ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
