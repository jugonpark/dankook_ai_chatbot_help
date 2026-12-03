import { SlidersHorizontal, UserCheck } from 'lucide-react';
import {
  USER_ROLE_LABELS,
  type CampusOption,
  type UserProfile,
  type UserRole,
} from '../../types/life';

interface UserProfileBarProps {
  profile: UserProfile;
  onChange: (patch: Partial<UserProfile>) => void;
}

const ROLES: UserRole[] = ['freshman', 'enrolled', 'returning', 'graduating', 'graduate', 'alumni'];

export function UserProfileBar({ profile, onChange }: UserProfileBarProps) {
  return (
    <section
      aria-label="맞춤 이용자 설정"
      className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[#0a2a5e]">
          <UserCheck className="h-4 w-4" />
          맞춤 프로필 설정
          <span className="font-normal text-slate-400">(브라우저 로컬 저장 · 개인정보 미수집)</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="inline-flex items-center gap-1 text-slate-600">
            <SlidersHorizontal className="h-3 w-3" />
            <select
              value={profile.campus}
              onChange={(e) => onChange({ campus: e.target.value as CampusOption })}
              aria-label="캠퍼스 선택"
              className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800"
            >
              <option value="both">죽전·천안 전체</option>
              <option value="jukjeon">죽전캠퍼스</option>
              <option value="cheonan">천안캠퍼스</option>
            </select>
          </label>

          <select
            value={profile.grade ?? ''}
            onChange={(e) =>
              onChange({ grade: e.target.value ? Number(e.target.value) : null })
            }
            aria-label="학년 선택"
            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800"
          >
            <option value="">학년 선택</option>
            {[1, 2, 3, 4, 5, 6].map((g) => (
              <option key={g} value={g}>
                {g}학년
              </option>
            ))}
          </select>

          <select
            value={profile.admissionYear ?? ''}
            onChange={(e) =>
              onChange({ admissionYear: e.target.value ? Number(e.target.value) : null })
            }
            aria-label="입학연도 선택"
            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800"
          >
            <option value="">입학연도</option>
            {[2026, 2025, 2024, 2023, 2022, 2021, 2020].map((y) => (
              <option key={y} value={y}>
                {y}학번
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {ROLES.map((r) => {
          const active = profile.role === r;
          return (
            <button
              key={r}
              type="button"
              onClick={() => onChange({ role: r })}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                active
                  ? 'bg-[#0a2a5e] text-white shadow-2xs'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-[#14499b] hover:text-[#0a2a5e]'
              }`}
            >
              {USER_ROLE_LABELS[r]}
            </button>
          );
        })}
      </div>
    </section>
  );
}
