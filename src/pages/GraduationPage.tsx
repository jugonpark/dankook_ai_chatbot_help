import { useEffect, useState } from 'react';
import { AlertTriangle, CheckSquare, ExternalLink, GraduationCap, Square } from 'lucide-react';
import type { PersonalAcademicSummary } from '../services/personal/academicMetrics';
import type { Article } from '../types/regulation';

interface GraduationPageProps {
  articleMap: Map<string, Article>;
  onOpenArticle: (article: Article) => void;
  personalSummary?: PersonalAcademicSummary;
}

const CHECKLIST_KEY = 'dku-rule-finder:grad-checklist';

const CHECKLIST_ITEMS = [
  {
    id: 'self-diag',
    title: '웹정보시스템 공식 [졸업이수 자가진단 시뮬레이션] 실행 완료',
    detail: '포털 → 웹정보시스템 → 학사정보 → 졸업관리에서 초기화·재생성 후 부족 영역 확인',
  },
  {
    id: 'total-credits',
    title: '본인 입학연도·학과 기준 총 졸업요구학점 충족 확인',
    detail: '학칙 제47조 기본 130학점(건축·의·치·약 등 단과대별 별도 기준 확인)',
  },
  {
    id: 'major-liberal',
    title: '교양필수·전공필수·전공선택 및 다전공(해당 시) 이수요건 확인',
    detail: '다전공 포기 시 주전공 요건 충족 여부 확인 (학칙 시행세칙 제32조)',
  },
  {
    id: 'thesis-cert',
    title: '졸업논문(작품·실기·시험 대체 포함) 및 졸업인증제 통과 확인',
    detail: '학과별 논문 제출 기한 및 졸업인증제(영어 등) 면제/제출 기준 확인',
  },
  {
    id: 'retake-waiver',
    title: '재수강·학점포기 계획이 있다면 졸업사정 전 완료',
    detail: '학사학위취득유예자는 재수강·학점포기 불가 (시행세칙 제7조, 제7조의3)',
  },
  {
    id: 'advisor',
    title: '최종 학기 지도교수 또는 학과사무실 졸업사정 확인 상담',
    detail: '자가진단표 출력물 지참하여 최종 누락 여부 점검',
  },
];

const COMPARISON_ROWS = [
  {
    term: '졸업',
    meaning: '수업연한 및 졸업요구학점·졸업논문·졸업인증 등 모든 요건을 충족하여 학위를 취득',
    status: '졸업생 (학사학위 수여)',
    tuition: '추가 등록 없음',
    note: '재학생 전용 소프트웨어(MS 365 등) 이용 종료',
  },
  {
    term: '수료',
    meaning: '소정 학점은 이수했으나 졸업논문·졸업인증 등 일부 학위수여 요건이 미충족된 상태',
    status: '수료생 (학위 미수여)',
    tuition: '별도 기준 확인',
    note: '대학원은 연구등록 규정 적용 (대학원 시행세칙 제16장)',
  },
  {
    term: '학사학위취득유예 (졸업유예)',
    meaning: '졸업요건을 모두 충족했으나 취·창업 준비 등으로 학위 취득을 최대 4개 학기까지 연기',
    status: '유예생 (1회 1학기, 최대 4학기)',
    tuition: '추가 수강학점 구간에 따라 시행세칙 제10조제2항 기준 부과',
    note: '재수강·학점포기 불가 / 기간 종료 후 미신청 시 자동 졸업사정',
  },
  {
    term: '초과학기 (수업연한 초과)',
    meaning: '정규 수업연한(통상 8학기)을 초과하여 부족한 졸업학점·필수과목을 추가 이수',
    status: '재학생 (수업연한 초과자)',
    tuition: '수강신청 학점에 따른 차등 등록금 (시행세칙 제10조제2항)',
    note: '졸업요건 미충족 상태에서 학점 이수를 위해 등록',
  },
];

export function GraduationPage({
  articleMap,
  onOpenArticle,
  personalSummary,
}: GraduationPageProps) {
  const [checked, setChecked] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(CHECKLIST_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(CHECKLIST_KEY, JSON.stringify(checked));
    } catch {
      // ignore
    }
  }, [checked]);

  const toggle = (id: string) => {
    setChecked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const progress = Math.round((checked.length / CHECKLIST_ITEMS.length) * 100);
  const art47 = articleMap.get('DKU-2-1-1-ARTICLE-47');
  const art53_2 = articleMap.get('DKU-2-1-2-ARTICLE-53-2');
  const art10 = articleMap.get('DKU-2-1-2-ARTICLE-10');

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 px-4 py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-[#0a2a5e]">
            <GraduationCap className="h-5 w-5" />
            졸업 준비 도우미
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            졸업·수료·학사학위취득유예·초과학기의 차이를 비교하고, 공식 졸업자가진단 전 자가
            체크리스트를 점검할 수 있습니다.
          </p>
        </div>
        <a
          href="https://www.dankook.ac.kr/web/kor/thesis"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0a2a5e] px-4 py-2 text-xs font-semibold text-white hover:bg-[#14499b]"
        >
          공식 졸업 안내 · 자가진단 바로가기
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>

      {/* Personalized MY 단잇 Credit Progress (clearly labeled as self-managed estimate) */}
      {personalSummary && personalSummary.earnedCredits > 0 && (
        <div className="rounded-2xl border border-[#dbeafe] bg-[var(--accent-tint)]/60 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-[var(--primary)]">
              MY 단잇 개인 취득학점 현황 (사용자 입력 목표 기준 · 공식 졸업 판정 아님)
            </span>
            <span className="font-bold text-[var(--accent)]">
              취득 {personalSummary.earnedCredits}학점
              {personalSummary.graduationProgress.targetCredits !== null
                ? ` / 목표 ${personalSummary.graduationProgress.targetCredits}학점 (잔여 ${personalSummary.graduationProgress.remainingCredits}학점 · ${personalSummary.graduationProgress.percent}%)`
                : ' (MY 단잇에서 목표학점 설정 가능)'}
            </span>
          </div>
        </div>
      )}

      {/* Honest disclaimer banner */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <div>
          <p className="font-bold">졸업 가능 여부 확정 판정 불가 안내</p>
          <p className="mt-0.5">
            입학연도별·학과별 교육과정, 교양 영역 기준, 졸업인증제 요건은 서로 다릅니다. 본 도구는
            체크리스트 점검과 학칙 비교를 지원하며, 최종 졸업 가능 여부는 반드시 단국대학교 포털
            웹정보시스템의 <strong>공식 졸업이수 자가진단 시뮬레이션</strong>과 소속 학과사무실에서
            확인하세요.
          </p>
        </div>
      </div>

      {/* 4-way Comparison Table */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#0a2a5e]">
            졸업 · 수료 · 학사학위취득유예 · 초과학기 비교
          </h2>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {[art47, art53_2, art10].filter((a): a is Article => Boolean(a)).map((art) => (
              <button
                key={art.id}
                type="button"
                onClick={() => onOpenArticle(art)}
                className="rounded-lg border border-blue-200 bg-blue-50/50 px-2.5 py-1 font-medium text-[#0a2a5e] hover:bg-blue-100"
              >
                {art.regulation_name} {art.article_number}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
              <tr>
                <th className="px-3 py-2.5 font-bold">구분</th>
                <th className="px-3 py-2.5 font-bold">개념 및 조건</th>
                <th className="px-3 py-2.5 font-bold">학적 상태</th>
                <th className="px-3 py-2.5 font-bold">등록금 기준</th>
                <th className="px-3 py-2.5 font-bold">주요 주의사항</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.term} className="align-top">
                  <td className="px-3 py-3 font-bold whitespace-nowrap text-[#0a2a5e]">{row.term}</td>
                  <td className="px-3 py-3 text-slate-700">{row.meaning}</td>
                  <td className="px-3 py-3 text-slate-700">{row.status}</td>
                  <td className="px-3 py-3 text-slate-700">{row.tuition}</td>
                  <td className="px-3 py-3 text-slate-600">{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Interactive Self Checklist */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-[#0a2a5e]">졸업 준비 자가 점검 체크리스트</h2>
            <p className="text-xs text-slate-500">체크 상태는 현재 브라우저에만 안전하게 저장됩니다.</p>
          </div>
          <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-[#14499b]">
            {checked.length} / {CHECKLIST_ITEMS.length} 완료 ({progress}%)
          </span>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full bg-[#14499b] transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>

        <div className="space-y-2">
          {CHECKLIST_ITEMS.map((item) => {
            const done = checked.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => toggle(item.id)}
                className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                  done
                    ? 'border-emerald-200 bg-emerald-50/50'
                    : 'border-slate-200 bg-white hover:border-blue-200'
                }`}
              >
                {done ? (
                  <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                )}
                <div>
                  <p className={`text-sm font-semibold ${done ? 'text-emerald-900 line-through' : 'text-slate-900'}`}>
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">{item.detail}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
