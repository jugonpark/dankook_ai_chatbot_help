import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  BookOpen,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Copy,
  ExternalLink,
  Gift,
  GraduationCap,
  History,
} from 'lucide-react';
import { LIFE_TYPE_LABELS } from '../../types/life';
import type { Article, AudienceScope, StructuredAnswer } from '../../types/regulation';
import type { ActiveTab } from '../Layout/Sidebar';
import { AgentResultPanel } from './AgentResultPanel';

interface AnswerCardProps {
  answer: StructuredAnswer;
  favoriteIds?: string[];
  onToggleFavorite?: (id: string) => void;
  onOpenArticle: (article: Article) => void;
  onAskQuestion: (question: string) => void;
  onSwitchScope: (scope: AudienceScope) => void;
  onNavigateTab?: (tab: ActiveTab) => void;
  onConfirmPersonalMutation?: (mutationId: string) => Promise<boolean> | void;
  onCancelPersonalMutation?: (mutationId: string) => void;
}

interface FeatureShortcut {
  label: string;
  desc: string;
  tab: ActiveTab;
  icon: typeof Calculator;
}

/** Suggests ONLY actually implemented features relevant to the answer's topic. */
function getContextualShortcuts(answer: StructuredAnswer): FeatureShortcut[] {
  const shortcuts: FeatureShortcut[] = [];
  const added = new Set<string>();
  const add = (s: FeatureShortcut) => {
    const key = `${s.tab}:${s.label}`;
    if (!added.has(key)) {
      added.add(key);
      shortcuts.push(s);
    }
  };

  const primaryId = answer.primaryArticle?.id ?? '';
  const topic = answer.conversationMeta?.topic;
  const q = answer.query;

  // Topic-first strict routing so unrelated tools (e.g. 증명서 발급 or 학점포기 on pure 재수강) never leak
  if (topic === 'retake' || primaryId === 'DKU-2-1-2-ARTICLE-7') {
    add({
      label: '재수강 시뮬레이터 열기',
      desc: '학칙 시행세칙 제7조(A 상한·6학점)를 반영해 평점 변화를 계산해 보세요',
      tab: 'gpa',
      icon: Calculator,
    });
  }
  if (
    topic === 'credit_waiver' ||
    primaryId === 'DKU-2-1-2-ARTICLE-7-3' ||
    answer.secondaryArticles.some((a) => a.id === 'DKU-2-1-2-ARTICLE-7-3')
  ) {
    add({
      label: '학점포기 시뮬레이터 열기',
      desc: '학칙 시행세칙 제7조의3(4학기·6학점·W 표기) 조건을 시뮬레이션하세요',
      tab: 'gpa',
      icon: Calculator,
    });
  }
  if (
    topic === 'graduation' ||
    topic === 'graduation_deferral' ||
    topic === 'early_graduation' ||
    primaryId === 'DKU-2-1-1-ARTICLE-47' ||
    primaryId === 'DKU-2-1-2-ARTICLE-53-2'
  ) {
    add({
      label: '졸업 준비 체크리스트 열기',
      desc: '졸업·수료·유예·초과학기 비교 및 자가 점검',
      tab: 'graduation',
      icon: GraduationCap,
    });
  }
  if (
    topic === 'leave_of_absence' ||
    topic === 'return_to_school' ||
    topic === 'transfer' ||
    topic === 'multi_major' ||
    topic === 'excused_absence' ||
    topic === 'certificate'
  ) {
    add({
      label: '학사행정 신청 가이드 보기',
      desc: '신청 절차, 필요 서류, 담당 부서 안내',
      tab: 'guides',
      icon: ClipboardList,
    });
  }
  if (topic === 'student_benefit' || answer.lifeItems?.some((h) => h.item.type === 'student_benefit')) {
    add({
      label: '학교 혜택 전체 보기',
      desc: '무료 소프트웨어 및 IT4U 이용 자격 확인',
      tab: 'benefits',
      icon: Gift,
    });
  }
  if (/개정|변경|부칙/.test(q)) {
    add({
      label: '학칙 개정사항 보기',
      desc: '최근(2024~2026) 공식 부칙 및 시행일 확인',
      tab: 'revisions',
      icon: History,
    });
  }

  return shortcuts.slice(0, 2);
}

export function AnswerCard({
  answer,
  favoriteIds = [],
  onToggleFavorite,
  onOpenArticle,
  onAskQuestion,
  onSwitchScope,
  onNavigateTab,
  onConfirmPersonalMutation,
  onCancelPersonalMutation,
}: AnswerCardProps) {
  const [showOriginal, setShowOriginal] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [copied, setCopied] = useState(false);
  const [mutationHandled, setMutationHandled] = useState<'idle' | 'submitting' | 'confirmed' | 'cancelled' | 'error'>('idle');

  const lifeHits = answer.lifeItems ?? [];
  const shortcuts = getContextualShortcuts(answer);
  const conv = answer.conversationMeta;

  /* ==================== CASE 0: CONVERSATION POLICY DIRECT RESPONSES (GREET / THANK / CLARIFY / CALC) ==================== */
  if (
    conv &&
    (conv.policyAction === 'GREET' ||
      conv.policyAction === 'THANK' ||
      conv.policyAction === 'CLARIFY_SLOT')
  ) {
    return (
      <div className="space-y-3">
        <p className="text-[16px] leading-[1.7] text-[#172033]">{answer.coreAnswer}</p>
        {conv.quickReplies && conv.quickReplies.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {conv.quickReplies.map((label) => (
              <button
                key={label}
                type="button"
                onClick={() => onAskQuestion(label)}
                className="min-h-[42px] rounded-xl border border-[#2563eb] bg-[#eef4ff] px-4 py-2 text-[14px] font-semibold text-[#102e60] transition hover:bg-[#102e60] hover:text-white"
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {!conv.quickReplies && answer.suggestedQuestions.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {answer.suggestedQuestions.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onAskQuestion(q)}
                className="min-h-[38px] rounded-full border border-[#e2e8f0] bg-white px-3.5 py-1.5 text-[13px] font-medium text-[#172033] transition hover:border-[#2563eb] hover:bg-[#eef4ff]"
              >
                {q}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (conv?.policyAction === 'RUN_TOOL' && conv.calculationResult) {
    const calc = conv.calculationResult;
    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-[#cbd5e1] bg-white p-4 sm:p-5">
          <span className="inline-flex items-center gap-1 rounded-md bg-[#102e60] px-2.5 py-0.5 text-[12px] font-semibold text-white">
            <Calculator className="h-3.5 w-3.5" />
            {calc.title}
          </span>
          <p className="mt-2.5 text-[18px] font-bold text-[#102e60]">{calc.headline}</p>
          <ul className="mt-2.5 list-disc space-y-1 pl-5 text-[14px] text-[#172033]">
            {calc.details.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
          <p className="mt-3 text-[12px] text-[#64748b]">※ {calc.formulaNote}</p>
        </div>
        {onNavigateTab && (
          <button
            type="button"
            onClick={() => onNavigateTab('gpa')}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#cbd5e1] bg-white px-3.5 py-2 text-[13px] font-semibold text-[#102e60] hover:border-[#2563eb] hover:bg-[#eef4ff]"
          >
            <Calculator className="h-4 w-4 text-[#2563eb]" />
            학점 관리 시뮬레이터에서 재수강·학점포기까지 계산하기
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    );
  }

  const handleCopy = async () => {
    const primary = answer.primaryArticle;
    const lines = [
      `[단잇 (DAN:IT) 검색 결과]`,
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
      // ignore
    }
  };

  /* ==================== CASE 0.5: PHASE 6 ON-DEVICE AGENT RESPONSE ==================== */
  if (answer.agentMeta?.usedAgent) {
    const primary = answer.primaryArticle;
    const allRefs = [
      ...(primary ? [primary] : []),
      ...answer.secondaryArticles,
    ];
    const displayText =
      answer.localLLMMeta?.usedLocalLLM && answer.localLLMMeta.naturalExplanation
        ? answer.localLLMMeta.naturalExplanation
        : answer.coreAnswer;

    return (
      <div className="space-y-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <span className="inline-flex items-center rounded-md bg-[#102e60] px-2.5 py-0.5 font-semibold text-white">
              맞춤 학사 어시스턴트
            </span>
            <span className="font-medium text-[#64748b]">{answer.agentMeta.goalLabel}</span>
          </div>
          <p className="text-[16px] leading-[1.7] text-[#172033]">{displayText}</p>
        </div>

        <AgentResultPanel agentMeta={answer.agentMeta} />

        {answer.pendingPersonalMutation && (
          <div className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50/70 p-4 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  mutationHandled === 'confirmed'
                    ? 'bg-emerald-100 text-emerald-800'
                    : mutationHandled === 'cancelled'
                      ? 'bg-slate-200 text-slate-700'
                      : mutationHandled === 'error'
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-amber-200 text-amber-950'
                }`}
              >
                {mutationHandled === 'confirmed'
                  ? '저장 확인 처리됨'
                  : mutationHandled === 'cancelled'
                    ? '취소됨'
                    : mutationHandled === 'error'
                      ? '저장 실패 — 다시 확인해 주세요'
                      : mutationHandled === 'submitting'
                        ? '저장 처리 중…'
                        : '아직 저장되지 않음 · 확인 대기'}
              </span>
              <span className="font-semibold text-[var(--primary)]">
                {answer.pendingPersonalMutation.summary}
              </span>
            </div>

            {answer.pendingPersonalMutation.courses.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-amber-200 bg-white">
                <table className="w-full border-collapse text-left text-[12.5px]">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50 text-slate-600">
                      <th className="px-3 py-1.5">학기</th>
                      <th className="px-3 py-1.5">과목명</th>
                      <th className="px-3 py-1.5">학점</th>
                      <th className="px-3 py-1.5">성적</th>
                      <th className="px-3 py-1.5">이수구분</th>
                    </tr>
                  </thead>
                  <tbody>
                    {answer.pendingPersonalMutation.courses.map((c, idx) => (
                      <tr key={idx} className="border-b border-slate-50">
                        <td className="px-3 py-1.5">
                          {c.academicYear} {c.semester}
                        </td>
                        <td className="px-3 py-1.5 font-semibold text-[var(--text-primary)]">
                          {c.courseName}
                        </td>
                        <td className="px-3 py-1.5">{c.credits}</td>
                        <td className="px-3 py-1.5 font-bold text-[var(--primary)]">{c.grade}</td>
                        <td className="px-3 py-1.5">{c.courseCategory}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {answer.pendingPersonalMutation.scheduleMutation?.timetableEntry && (
              <div className="rounded-xl border border-amber-200 bg-white px-3 py-2 text-[12.5px] text-slate-700">
                <strong>
                  {answer.pendingPersonalMutation.scheduleMutation.timetableEntry.dayOfWeek}요일{' '}
                  {answer.pendingPersonalMutation.scheduleMutation.timetableEntry.startTime}~
                  {answer.pendingPersonalMutation.scheduleMutation.timetableEntry.endTime}
                </strong>{' '}
                · {answer.pendingPersonalMutation.scheduleMutation.timetableEntry.courseName}
                {answer.pendingPersonalMutation.scheduleMutation.timetableEntry.room
                  ? ` (${answer.pendingPersonalMutation.scheduleMutation.timetableEntry.room})`
                  : ''}
              </div>
            )}

            {answer.pendingPersonalMutation.scheduleMutation?.taskItem && (
              <div className="rounded-xl border border-amber-200 bg-white px-3 py-2 text-[12.5px] text-slate-700">
                <strong>[{answer.pendingPersonalMutation.scheduleMutation.taskItem.dueDate}]</strong>{' '}
                {answer.pendingPersonalMutation.scheduleMutation.taskItem.title} (
                {answer.pendingPersonalMutation.scheduleMutation.taskItem.kind === 'exam'
                  ? '시험'
                  : answer.pendingPersonalMutation.scheduleMutation.taskItem.kind === 'assignment'
                    ? '과제'
                    : '개인 일정'}
                )
              </div>
            )}

            {answer.pendingPersonalMutation.warnings.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-4 text-[12px] text-amber-900">
                {answer.pendingPersonalMutation.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              {onConfirmPersonalMutation && (
                <button
                  type="button"
                  disabled={mutationHandled !== 'idle' && mutationHandled !== 'error'}
                  onClick={async () => {
                    if (mutationHandled !== 'idle' && mutationHandled !== 'error') return;
                    const mutId = answer.pendingPersonalMutation!.mutationId;
                    setMutationHandled('submitting');
                    try {
                      const ok = await onConfirmPersonalMutation(mutId);
                      setMutationHandled(ok === false ? 'error' : 'confirmed');
                    } catch {
                      setMutationHandled('error');
                    }
                  }}
                  className="min-h-[38px] rounded-xl bg-[var(--primary)] px-4 py-1.5 font-semibold text-white hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {answer.pendingPersonalMutation.action === 'delete'
                    ? '삭제 확인'
                    : answer.pendingPersonalMutation.action === 'complete'
                      ? '완료 확인'
                      : '로컬 저장 확인'}
                </button>
              )}
              {onCancelPersonalMutation && (
                <button
                  type="button"
                  disabled={mutationHandled !== 'idle' && mutationHandled !== 'error'}
                  onClick={() => {
                    if (mutationHandled !== 'idle' && mutationHandled !== 'error') return;
                    setMutationHandled('cancelled');
                    onCancelPersonalMutation(answer.pendingPersonalMutation!.mutationId);
                  }}
                  className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-4 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  취소
                </button>
              )}
            </div>
          </div>
        )}

        {conv?.comparisonTable && (
          <div className="overflow-x-auto rounded-xl border border-[#e2e8f0] bg-white">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[#475569]">
                  {conv.comparisonTable.headers.map((h) => (
                    <th key={h} className="px-3 py-2 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {conv.comparisonTable.rows.map((row, rIdx) => (
                  <tr key={rIdx} className="border-b border-[#f1f5f9]">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-3 py-2 text-[#172033]">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {allRefs.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {allRefs.map((art, i) => (
              <button
                key={art.id}
                type="button"
                onClick={() => onOpenArticle(art)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#102e60] hover:border-[#2563eb] hover:bg-[#eef4ff]"
              >
                <span className="font-bold text-[#2563eb]">[{i + 1}]</span>
                <span>
                  {art.regulation_name} {art.article_number}({art.article_title})
                </span>
              </button>
            ))}
          </div>
        )}

        {answer.suggestedQuestions.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {answer.suggestedQuestions.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onAskQuestion(q)}
                className="min-h-[38px] rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3 py-1.5 text-[13px] font-medium text-[#172033] hover:border-[#2563eb] hover:bg-[#eef4ff] hover:text-[#102e60]"
              >
                {q}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  /* ==================== CASE 1: LIFE GUIDE ONLY (NO FORMAL REGULATION) ==================== */
  if (!answer.isGrounded || !answer.primaryArticle) {
    if (lifeHits.length > 0) {
      return (
        <div className="space-y-4">
          <div className="space-y-2">
            <span className="inline-flex items-center rounded-md bg-[#eef4ff] px-2.5 py-1 text-[12px] font-semibold text-[#102e60]">
              학교 안내 · 혜택 기반 답변
            </span>
            <p className="text-[16px] leading-[1.7] text-[#172033]">{lifeHits[0].item.summary}</p>
          </div>

          <div className="space-y-2.5">
            {lifeHits.map(({ item }, idx) => (
              <div
                key={item.id}
                className="rounded-2xl border border-[#e2e8f0] bg-white p-4 text-[14px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#102e60] text-[11px] font-bold text-white">
                      {idx + 1}
                    </span>
                    <span className="rounded bg-[#eef4ff] px-2 py-0.5 text-[12px] font-semibold text-[#102e60]">
                      {LIFE_TYPE_LABELS[item.type]}
                    </span>
                    <span className="font-bold text-[#172033]">{item.title}</span>
                  </div>
                  <a
                    href={item.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#2563eb] hover:underline"
                  >
                    공식 페이지
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
                <p className="mt-2 leading-relaxed text-[#475569]">{item.summary}</p>
                {item.application_steps.length > 0 && (
                  <ol className="mt-2.5 list-decimal space-y-1 pl-5 text-[13px] text-[#475569]">
                    {item.application_steps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                )}
                <p className="mt-2.5 text-[12px] text-[#64748b]">
                  비용: {item.cost} · 담당: {item.department} · 확인일: {item.last_verified_at}
                </p>
              </div>
            ))}
          </div>

          {shortcuts.length > 0 && onNavigateTab && (
            <div className="flex flex-wrap gap-2">
              {shortcuts.map(({ label, tab, icon: Icon }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => onNavigateTab(tab)}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-[13px] font-semibold text-[#102e60] hover:border-[#2563eb] hover:bg-[#eef4ff]"
                >
                  <Icon className="h-4 w-4" />
                  {label}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    /* ==================== CASE 2: UNGROUNDED / NO MATCH ==================== */
    return (
      <div className="space-y-3 rounded-2xl border border-amber-200 bg-white p-5">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-1 h-5 w-5 shrink-0 text-amber-600" />
          <div className="space-y-2.5">
            <p className="text-[16px] leading-[1.7] font-semibold text-[#172033]">
              {answer.coreAnswer}
            </p>
            <ul className="list-disc space-y-1 pl-5 text-[14px] text-[#64748b]">
              {answer.additionalNotes.map((note, i) => (
                <li key={i}>{note}</li>
              ))}
            </ul>
            <div className="pt-1">
              <a
                href={answer.officialSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#102e60] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#0b2247]"
              >
                {answer.officialSourceUrl.includes('it4u.dankook.ac.kr')
                  ? 'IT4U 학생 맞춤정보 바로가기'
                  : answer.officialSourceUrl.includes('icert.dankook.ac.kr')
                    ? '인터넷 증명발급 바로가기'
                    : answer.officialSourceUrl.includes('cms.dankook.ac.kr')
                      ? '학과 공식 공지 바로가기'
                      : answer.officialSourceUrl.includes('portal.dankook.ac.kr')
                        ? '단국대 포털 바로가기'
                        : '단국대 규정관리시스템 바로가기'}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ==================== CASE 3: UNIFIED GROUNDED OFFICIAL REGULATION ANSWER ==================== */
  const primary = answer.primaryArticle;
  const isBookmarked = favoriteIds.includes(primary.id);
  // Only show selected directly relevant evidence articles (already pruned by EvidenceSelector)
  const allCitedArticles: Article[] = [primary, ...answer.secondaryArticles];
  const usedLocalNatural = Boolean(
    answer.localLLMMeta?.usedLocalLLM && answer.localLLMMeta.naturalExplanation
  );
  // Unified single lead answer (NEVER duplicate Local LLM explanation + Phase 4 coreAnswer!)
  const unifiedLeadText = usedLocalNatural
    ? answer.localLLMMeta!.naturalExplanation!
    : answer.coreAnswer;

  return (
    <div className="space-y-5">
      {/* 1. Unified Core Answer (Single non-duplicated 16px editorial prose) */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="rounded-md bg-[#102e60] px-2.5 py-0.5 font-semibold text-white">
            공식 규정
          </span>
          <span className="font-semibold text-[#102e60]">
            {primary.regulation_name} {primary.article_number} ({primary.article_title})
          </span>
          {usedLocalNatural ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[12px] font-medium text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              로컬 AI 답변 · 근거 검증됨
            </span>
          ) : primary.review_status === 'verified' ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[12px] font-medium text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              검수 요약
            </span>
          ) : (
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[12px] font-medium text-[#64748b]">
              원문 발췌
            </span>
          )}
        </div>

        <p className="text-[16px] leading-[1.7] font-medium text-[#172033]">
          {unifiedLeadText}
          <sup className="ml-1 font-bold text-[#2563eb]">[1]</sup>
        </p>

        {conv?.wasRewritten && (
          <p className="text-[12px] text-[#64748b]">
            이전 대화 맥락 반영 검색: <span className="font-medium text-[#102e60]">“{conv.rewrittenQuery}”</span>
          </p>
        )}
        {answer.localLLMMeta?.fallbackTriggered && answer.localLLMMeta.fallbackReason && (
          <p className="text-[12px] text-amber-800">
            ⓘ{' '}
            {/GPU|device\s*lost|instance\s*reference|memory|oom/i.test(answer.localLLMMeta.fallbackReason)
              ? '기기 GPU 자원 제약으로 로컬 AI 실행이 중단되어 공식 근거 기반 검수 답변으로 전환했어요.'
              : /JSON|스키마|검증\s*실패|표현\s*품질|답변\s*적합성|실행\s*오류/i.test(answer.localLLMMeta.fallbackReason)
                ? '로컬 AI 응답이 형식·근거 검증을 통과하지 못해 공식 근거 기반 검수 답변으로 안전하게 전환했어요.'
                : answer.localLLMMeta.fallbackReason}
          </p>
        )}
      </div>

      {/* Comparison Table (when policyAction === COMPARE_SYSTEMS) */}
      {conv?.comparisonTable && (
        <div className="overflow-x-auto rounded-xl border border-[#e2e8f0] bg-white">
          <div className="border-b border-[#e2e8f0] bg-[#f5f7fa] px-3.5 py-2 text-[13px] font-bold text-[#102e60]">
            {conv.comparisonTable.title}
          </div>
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="bg-slate-50 text-[#172033]">
              <tr>
                {conv.comparisonTable.headers.map((h, i) => (
                  <th key={i} className="border-b border-[#e2e8f0] px-3 py-2 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {conv.comparisonTable.rows.map((row, ri) => (
                <tr key={ri} className="border-b border-slate-100 last:border-0">
                  {row.map((cell, ci) => (
                    <td
                      key={ci}
                      className={`px-3 py-2 ${ci === 0 ? 'font-semibold text-[#102e60]' : 'text-[#475569]'}`}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Scope clarification banner if 'all' returned mixed undergrad/grad */}
      {answer.needsScopeClarification && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-[#eef4ff] px-4 py-3 text-[14px] text-[#102e60]">
          <span>학부와 대학원 규정이 다를 수 있습니다. 해당 과정을 선택해 보세요.</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onSwitchScope('undergraduate')}
              className="min-h-[36px] rounded-lg bg-white px-3 py-1 text-[13px] font-semibold text-[#102e60] hover:bg-blue-50"
            >
              학부생 기준
            </button>
            <button
              type="button"
              onClick={() => onSwitchScope('graduate')}
              className="min-h-[36px] rounded-lg bg-white px-3 py-1 text-[13px] font-semibold text-[#102e60] hover:bg-blue-50"
            >
              대학원생 기준
            </button>
          </div>
        </div>
      )}

      {/* 2. Collapsible Conditions & Exceptions (Natural text first; expand details on demand) */}
      {(answer.conditions.length > 0 || answer.exceptions.length > 0) && (
        <div className="rounded-xl border border-[#e2e8f0] bg-white">
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-2.5 text-[13px] font-semibold text-[#102e60] hover:bg-[#f8fafc]"
          >
            <span>
              {showDetails
                ? '세부 조건 및 예외사항 접기'
                : `세부 조건 · 예외사항 보기 (${answer.conditions.length + answer.exceptions.length}건)`}
            </span>
            {showDetails ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {showDetails && (
            <div className="space-y-3 border-t border-[#e2e8f0] px-4 py-3">
              {answer.conditions.length > 0 && (
                <div className="border-l-2 border-[#2563eb] pl-3.5">
                  <h3 className="mb-1 text-[13px] font-bold text-[#102e60]">적용 조건 및 세부 기준</h3>
                  <ul className="list-disc space-y-1 pl-4 text-[14px] leading-[1.6] text-[#172033]">
                    {answer.conditions.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}
              {answer.exceptions.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
                  <h3 className="mb-1 text-[13px] font-bold text-amber-950">예외사항 및 주의점</h3>
                  <ul className="list-disc space-y-1 pl-4 text-[14px] leading-[1.6] text-amber-950">
                    {answer.exceptions.map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3. Collapsible Regulation Table (Collapsed by default so chat stays concise & readable) */}
      {answer.tables.length > 0 && (
        <div className="rounded-xl border border-[#e2e8f0] bg-white">
          <button
            type="button"
            onClick={() => setShowTable((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-2.5 text-[13px] font-semibold text-[#102e60] hover:bg-[#f8fafc]"
          >
            <span>
              {showTable
                ? '세부 기준 표 접기'
                : `세부 기준 표 펼치기 (${answer.tables[0].rows.length}개 항목)`}
            </span>
            {showTable ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {showTable && (
            <div className="overflow-x-auto border-t border-[#e2e8f0]">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead className="bg-[#f5f7fa] text-[#172033]">
                  <tr>
                    {answer.tables[0].headers.map((h, i) => (
                      <th key={i} className="border-b border-[#e2e8f0] px-3 py-2 font-semibold">
                        {h || '-'}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {answer.tables[0].rows.slice(0, 8).map((row, ri) => (
                    <tr key={ri} className="border-b border-slate-100 last:border-0">
                      {row.map((cell, ci) => (
                        <td key={ci} className="px-3 py-2 text-[#475569]">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 4. Perplexity-style Numbered Official Citations & Expandable Verbatim Text */}
      <div className="rounded-2xl border border-[#e2e8f0] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
          <span className="text-[13px] font-bold text-[#102e60]">공식 근거 및 출처</span>
          <div className="flex items-center gap-1.5">
            {onToggleFavorite && (
              <button
                type="button"
                onClick={() => onToggleFavorite(primary.id)}
                className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-[12px] font-medium transition ${
                  isBookmarked
                    ? 'border-amber-200 bg-amber-50 text-amber-700'
                    : 'border-[#e2e8f0] text-[#64748b] hover:bg-[#f5f7fa]'
                }`}
              >
                <Bookmark className={`h-3.5 w-3.5 ${isBookmarked ? 'fill-current' : ''}`} />
                {isBookmarked ? '저장됨' : '즐겨찾기'}
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#e2e8f0] px-2.5 py-1 text-[12px] font-medium text-[#64748b] hover:bg-[#f5f7fa]"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? '복사됨' : '복사'}
            </button>
          </div>
        </div>

        {/* Numbered Citation List */}
        <div className="space-y-2">
          {allCitedArticles.map((art, idx) => (
            <div
              key={art.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f5f7fa] px-3 py-2.5 text-[13px]"
            >
              <button
                type="button"
                onClick={() => onOpenArticle(art)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-[#2563eb]"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#102e60] text-[11px] font-bold text-white">
                  {idx + 1}
                </span>
                <span className="truncate font-semibold text-[#172033]">
                  {art.regulation_name} ({art.regulation_id}) {art.article_number} {art.article_title}
                </span>
              </button>
              <span className="text-[12px] text-[#64748b]">
                {art.audience === 'undergraduate' ? '학부' : '대학원'} · 개정 {art.revision_date}
              </span>
            </div>
          ))}
        </div>

        {/* Expandable Verbatim Text + Official Link */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[13px]">
          <button
            type="button"
            onClick={() => setShowOriginal((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1.5 font-semibold text-[#102e60] hover:text-[#2563eb]"
          >
            <BookOpen className="h-4 w-4" />
            {showOriginal ? '조항 원문 접기' : `조항 원문 펼치기 (p.${primary.source_locator.page_start})`}
            {showOriginal ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          <a
            href={answer.officialSourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[36px] items-center gap-1 font-semibold text-[#2563eb] hover:underline"
          >
            단국대 규정관리시스템
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        {showOriginal && (
          <div className="mt-2.5 rounded-xl bg-[#f5f7fa] p-4 text-[14px] leading-[1.7] whitespace-pre-wrap text-[#172033]">
            {primary.display_text || primary.original_text}
          </div>
        )}
      </div>

      {/* 5. Related Feature Deep Links & Related Official Guides (Subtle, secondary to core answer) */}
      {(shortcuts.length > 0 || lifeHits.length > 0) && (
        <div className="space-y-2">
          <p className="text-[13px] font-semibold text-[#64748b]">관련 기능 및 학교 안내</p>
          <div className="flex flex-wrap gap-2">
            {onNavigateTab &&
              shortcuts.map(({ label, tab, icon: Icon }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => onNavigateTab(tab)}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#cbd5e1] bg-white px-3.5 py-2 text-[13px] font-semibold text-[#102e60] transition hover:border-[#2563eb] hover:bg-[#eef4ff]"
                >
                  <Icon className="h-4 w-4 text-[#2563eb]" />
                  <span>{label}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-[#64748b]" />
                </button>
              ))}
            {lifeHits.slice(0, 2).map(({ item }) => (
              <a
                key={item.id}
                href={item.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-[13px] font-medium text-[#172033] transition hover:border-[#2563eb]"
              >
                <span className="rounded bg-[#eef4ff] px-1.5 py-0.5 text-[11px] font-semibold text-[#102e60]">
                  {LIFE_TYPE_LABELS[item.type]}
                </span>
                <span>{item.title}</span>
                <ExternalLink className="h-3.5 w-3.5 text-[#64748b]" />
              </a>
            ))}
          </div>
        </div>
      )}

      {/* 6. Additional Notes (subtle) */}
      {answer.additionalNotes.length > 0 && (
        <div className="text-[13px] leading-relaxed text-[#64748b]">
          {answer.additionalNotes.map((n, i) => (
            <p key={i}>※ {n}</p>
          ))}
        </div>
      )}

      {/* 7. Suggested Follow-up Questions */}
      {answer.suggestedQuestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {answer.suggestedQuestions.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => onAskQuestion(q)}
              className="min-h-[38px] rounded-full border border-[#e2e8f0] bg-white px-3.5 py-1.5 text-[13px] font-medium text-[#172033] transition hover:border-[#2563eb] hover:bg-[#eef4ff] hover:text-[#102e60]"
            >
              {q}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
