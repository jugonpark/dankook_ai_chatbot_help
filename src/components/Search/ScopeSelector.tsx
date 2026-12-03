import { GraduationCap, Layers, User } from 'lucide-react';
import type { AudienceScope } from '../../types/regulation';

interface ScopeSelectorProps {
  scope: AudienceScope;
  onChange: (scope: AudienceScope) => void;
  compact?: boolean;
}

const OPTIONS: Array<{ value: AudienceScope; label: string; desc: string; icon: typeof User }> = [
  { value: 'undergraduate', label: '학부생', desc: '학칙 · 학칙 시행세칙', icon: User },
  { value: 'graduate', label: '대학원생', desc: '대학원 학칙 · 시행세칙', icon: GraduationCap },
  { value: 'all', label: '전체 규정', desc: '학부 + 대학원 통합', icon: Layers },
];

export function ScopeSelector({ scope, onChange, compact = false }: ScopeSelectorProps) {
  return (
    <div
      className={`inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1 ${
        compact ? 'gap-1' : 'w-full gap-1 sm:w-auto'
      }`}
      role="radiogroup"
      aria-label="검색 대상 규정 범위"
    >
      {OPTIONS.map(({ value, label, desc, icon: Icon }) => {
        const active = scope === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(value)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:flex-initial ${
              active
                ? 'bg-[#0a2a5e] text-white shadow-xs'
                : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
            }`}
            title={desc}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}
