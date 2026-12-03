import { Cpu, Database, ExternalLink, Lock, ShieldAlert } from 'lucide-react';
import { BrandMark, DanitWordmark } from '../components/Brand/BrandMark';
import type { Manifest, Regulation } from '../types/regulation';

interface AboutPageProps {
  manifest: Manifest | null;
  regulations: Regulation[];
}

export function AboutPage({ manifest, regulations }: AboutPageProps) {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center gap-4">
          <BrandMark variant="guide" size={72} ariaLabel="단잇 안내 마스코트" className="shrink-0" />
          <div className="min-w-0 flex-1">
            <span className="rounded-full bg-[var(--accent-tint)] px-2.5 py-1 text-xs font-semibold text-[var(--primary)]">
              2026 CTL Championship 학생공모전 · 비공식 학생 프로젝트
            </span>
            <div className="mt-2.5 flex flex-wrap items-baseline gap-2">
              <DanitWordmark />
              <span className="text-sm font-semibold text-[var(--accent)]">단국과 학생을 잇다</span>
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
              단잇(DAN:IT)은 단국대학교 학생을 위한 대학생활 AI 도우미입니다. 학칙·시행세칙,
              학사행정, 졸업 준비, 학점 관리, 장학금, 학교 혜택을 외부 API 없이 브라우저에서 바로
              찾을 수 있도록 돕습니다.
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-2 flex items-center gap-2 text-sm font-bold text-[#0a2a5e]">
            <Cpu className="h-4 w-4" />
            외부 LLM API 없는 온디바이스 검색
          </div>
          <p className="text-xs leading-relaxed text-slate-600">
            OpenAI·Gemini·Claude 등 외부 AI 추론 API나 상시 백엔드 서버를 전혀 사용하지 않습니다.
            사전 계산된 조항 벡터 인덱스(Float32Array)와 브라우저 내{' '}
            <code>Transformers.js</code> (<code>multilingual-e5-small</code>, ONNX/WASM)를 Web
            Worker에서 실행하며, BM25 + 한국어 문자 n-gram 검색 결과를 Reciprocal Rank Fusion(RRF)으로
            통합합니다.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-2 flex items-center gap-2 text-sm font-bold text-[#0a2a5e]">
            <Lock className="h-4 w-4" />
            개인정보 처리 방식
          </div>
          <p className="text-xs leading-relaxed text-slate-600">
            회원가입, 로그인, 개인정보 수집 기능이 없습니다. 사용자가 입력하는 질문은 외부 서버로
            전송되지 않고 브라우저 메모리에서만 처리됩니다. 최근 확인한 조항 목록만 사용자의 로컬
            브라우저(<code>localStorage</code>)에 저장됩니다.
          </p>
        </div>
      </div>

      {/* Data sources */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-[#0a2a5e]">
            <Database className="h-4 w-4" />
            데이터 출처 및 개정일
          </div>
          {manifest && (
            <span className="text-[11px] text-slate-500">
              데이터셋 버전: <code>{manifest.dataset_version}</code>
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">규정번호</th>
                <th className="px-3 py-2 font-semibold">규정명</th>
                <th className="px-3 py-2 font-semibold">대상</th>
                <th className="px-3 py-2 font-semibold">현행 조항</th>
                <th className="px-3 py-2 font-semibold">개정일</th>
                <th className="px-3 py-2 font-semibold">시행일</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {regulations.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2 font-mono text-slate-700">{r.id}</td>
                  <td className="px-3 py-2 font-semibold text-slate-900">{r.regulation_name}</td>
                  <td className="px-3 py-2 text-slate-600">
                    {r.audience === 'undergraduate' ? '학부' : '대학원'}
                  </td>
                  <td className="px-3 py-2 text-slate-600">{r.active_article_count}조</td>
                  <td className="px-3 py-2 text-slate-600">{r.revision_date}</td>
                  <td className="px-3 py-2 text-slate-500">{r.effective_date ?? '부칙 참조'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex justify-end">
          <a
            href="https://rule.dankook.ac.kr/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#14499b] hover:underline"
          >
            단국대학교 공식 규정관리시스템 (https://rule.dankook.ac.kr/)
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* Limitations */}
      <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
        <div className="mb-2 flex items-center gap-2 text-sm font-bold text-amber-950">
          <ShieldAlert className="h-4 w-4" />
          AI 검색의 한계 및 공식 확인 안내
        </div>
        <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-amber-950">
          <li>
            본 서비스는 학생공모전 프로젝트로 개발되었으며 단국대학교 공식 행정 안내 시스템이
            아닙니다.
          </li>
          <li>
            등록된 4개 규정(학칙, 학칙 시행세칙, 대학원 학칙, 대학원 학칙 시행세칙) 외의 개별
            내규·장학규정·생활관 규정·학과별 내규는 포함되어 있지 않습니다.
          </li>
          <li>
            외부 생성형 LLM을 사용하지 않으므로 복잡한 개인 상황의 법규 해석이나 다중 문맥 추론은
            지원하지 않으며, 검색된 근거 조항과 검수 요약을 구조화하여 제공합니다.
          </li>
          <li>
            중요한 학사 결정(휴·복학, 졸업, 재수강, 학점포기 등) 전에는 반드시 공식 규정관리시스템
            원문 또는 소속 학과·교무처/대학원 교학처에 최종 확인하시기 바랍니다.
          </li>
        </ul>
      </div>
    </div>
  );
}
