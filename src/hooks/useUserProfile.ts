import { useCallback, useState } from 'react';
import type { UserProfile } from '../types/life';

const PROFILE_KEY = 'dku-rule-finder:user-profile';
const FAVORITES_KEY = 'dku-rule-finder:favorites';

const DEFAULT_PROFILE: UserProfile = {
  role: 'enrolled',
  campus: 'both',
  grade: null,
  admissionYear: null,
};

export function useUserProfile() {
  const [profile, setProfileState] = useState<UserProfile>(() => {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (raw) return { ...DEFAULT_PROFILE, ...(JSON.parse(raw) as Partial<UserProfile>) };
    } catch {
      // ignore
    }
    return DEFAULT_PROFILE;
  });

  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(FAVORITES_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const updateProfile = useCallback((patch: Partial<UserProfile>) => {
    setProfileState((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const toggleFavorite = useCallback((id: string) => {
    setFavoriteIds((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((x) => x !== id) : [id, ...prev].slice(0, 40);
      try {
        localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const isFavorite = useCallback((id: string) => favoriteIds.includes(id), [favoriteIds]);

  return {
    profile,
    updateProfile,
    favoriteIds,
    toggleFavorite,
    isFavorite,
  };
}
