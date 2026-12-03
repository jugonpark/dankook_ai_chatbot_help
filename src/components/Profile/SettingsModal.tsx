import { Trash2, X } from 'lucide-react';
import {
  USER_ROLE_LABELS,
  type CampusOption,
  type UserProfile,
  type UserRole,
} from '../../types/life';
import type { AudienceScope } from '../../types/regulation';

interface SettingsModalProps {
  open: boolean;
  profile: UserProfile;
  scope: AudienceScope;
  sessionCount: number;
  onClose: () => void;
  onUpdateProfile: (patch: Partial<UserProfile>) => void;
  onChangeScope: (scope: AudienceScope) => void;
  onClearAllSessions: () => void;
}

const ROLES: UserRole[] = ['freshman', 'enrolled', 'returning', 'graduating', 'graduate', 'alumni'];

const SCOPES: Array<{ value: AudienceScope; label: string; desc: string }> = [
  { value: 'undergraduate', label: '학부 규정', desc: '학칙 · 학칙 시행세칙' },
  { value: 'graduate', label: '대학원 규정', desc: '대학원 학칙 · 시행세칙' },
  { value: 'all', label: '전체 규정', desc: '학부 + 대학원 통합 검색' },
];

export function SettingsModal({
  open,
  profile,
  scope,
  sessionCount,
  onClose,
  onUpdateProfile,
  onChangeScope,
  onClearAllSessions,
}: SettingsModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#172033]/40 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="맞춤 이용자 및 검색 범위 설정"
    >
      <div
        className="w-full max-w-lg rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#e2e8f0] pb-3.5">
          <div>
            <h2 className="text-[18px] font-bold text-[#102e60]">학생 유형 및 검색 범위 설정</h2>
            <p className="mt-0.5 text-[13px] text-[#64748b]">
              설정은 이 브라우저에만 저장되며 개인정보를 수집하지 않습니다.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#64748b] hover:bg-[#f5f7fa]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          {/* 1. Student Role */}
          <div>
            <p className="mb-2 text-[14px] font-semibold text-[#172033]">학생 유형</p>
            <div className="grid grid-cols-3 gap-2">
              {ROLES.map((r) => {
                const active = profile.role === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => onUpdateProfile({ role: r })}
                    className={`min-h-[42px] rounded-xl border px-3 py-2 text-[14px] font-medium transition ${
                      active
                        ? 'border-[#102e60] bg-[#102e60] text-white'
                        : 'border-[#e2e8f0] bg-white text-[#172033] hover:border-[#2563eb]'
                    }`}
                  >
                    {USER_ROLE_LABELS[r]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Regulation Scope */}
          <div>
            <p className="mb-2 text-[14px] font-semibold text-[#172033]">학칙 검색 범위</p>
            <div className="grid grid-cols-3 gap-2">
              {SCOPES.map((s) => {
                const active = scope === s.value;
                return (
                  <button
                    key={s.value}
                    type="button"
                    onClick={() => onChangeScope(s.value)}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-left transition ${
                      active
                        ? 'border-[#2563eb] bg-[#eef4ff] text-[#102e60]'
                        : 'border-[#e2e8f0] bg-white text-[#172033] hover:border-[#2563eb]'
                    }`}
                  >
                    <span className="block text-[14px] font-semibold">{s.label}</span>
                    <span className="block text-[11px] text-[#64748b]">{s.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Optional Campus / Grade / Admission Year */}
          <div className="grid grid-cols-3 gap-2.5">
            <label className="space-y-1 text-[13px]">
              <span className="font-medium text-[#64748b]">캠퍼스</span>
              <select
                value={profile.campus}
                onChange={(e) => onUpdateProfile({ campus: e.target.value as CampusOption })}
                className="min-h-[42px] w-full rounded-xl border border-[#e2e8f0] bg-[#f5f7fa] px-2.5 text-[14px] text-[#172033]"
              >
                <option value="both">전체</option>
                <option value="jukjeon">죽전</option>
                <option value="cheonan">천안</option>
              </select>
            </label>

            <label className="space-y-1 text-[13px]">
              <span className="font-medium text-[#64748b]">학년</span>
              <select
                value={profile.grade ?? ''}
                onChange={(e) =>
                  onUpdateProfile({ grade: e.target.value ? Number(e.target.value) : null })
                }
                className="min-h-[42px] w-full rounded-xl border border-[#e2e8f0] bg-[#f5f7fa] px-2.5 text-[14px] text-[#172033]"
              >
                <option value="">선택 안 함</option>
                {[1, 2, 3, 4, 5, 6].map((g) => (
                  <option key={g} value={g}>
                    {g}학년
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-[13px]">
              <span className="font-medium text-[#64748b]">입학연도</span>
              <select
                value={profile.admissionYear ?? ''}
                onChange={(e) =>
                  onUpdateProfile({
                    admissionYear: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className="min-h-[42px] w-full rounded-xl border border-[#e2e8f0] bg-[#f5f7fa] px-2.5 text-[14px] text-[#172033]"
              >
                <option value="">선택 안 함</option>
                {[2026, 2025, 2024, 2023, 2022, 2021, 2020].map((y) => (
                  <option key={y} value={y}>
                    {y}학번
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* 4. Local Chat History Control */}
          <div className="flex items-center justify-between rounded-xl bg-[#f5f7fa] px-4 py-3 text-[13px]">
            <span className="text-[#475569]">
              브라우저에 저장된 최근 대화 <strong>{sessionCount}</strong>건
            </span>
            <button
              type="button"
              disabled={sessionCount === 0}
              onClick={onClearAllSessions}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 py-1 font-semibold text-rose-600 hover:bg-rose-50 disabled:text-slate-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              기록 삭제
            </button>
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl bg-[#102e60] px-6 text-[14px] font-semibold text-white hover:bg-[#0b2247]"
          >
            적용 완료
          </button>
        </div>
      </div>
    </div>
  );
}
