import { MeHome, type ProjectRole } from '@tatva/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { readCache, writeCache } from './offline-cache';

/**
 * R-05-home (015, 016, 017): the signed-in Home's one read, `GET /me/home`, with an offline copy.
 *
 * The copy lives in `offline-cache.ts`, which is per account, wiped at sign-out and kept 24 hours,
 * so 017's "Showing what was loaded" also works after the app was closed and reopened offline.
 */

export const meHomeApi = {
  read: () => api.request('/me/home', { schema: MeHome, screenId: 'H-10' }),
};

const CACHE_KEY = 'me-home';

export interface MeHomeRead {
  data: MeHome | null;
  /** When `data` was fetched (now, or when the offline copy was saved). */
  loadedAt: string | null;
  /** `data` is the offline copy, not this visit's answer. */
  fromCache: boolean;
  /** The last read failed; `data` (if any) is older. */
  failed: boolean;
  loading: boolean;
  retry: () => void;
}

export function useMeHome(enabled: boolean, refreshKey = 0): MeHomeRead {
  const [data, setData] = useState<MeHome | null>(null);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(enabled);
  const [attempt, setAttempt] = useState(0);
  const haveLive = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setLoading(true);
    // The copy first, so an offline open shows the last home at once (017); a live answer wins.
    void readCache(CACHE_KEY, MeHome).then((c) => {
      if (!live || !c || haveLive.current) return;
      setData(c.value);
      setLoadedAt(c.savedAt);
      setFromCache(true);
    });
    meHomeApi
      .read()
      .then((home) => {
        if (!live) return;
        haveLive.current = true;
        const now = new Date();
        writeCache(CACHE_KEY, home, now);
        setData(home);
        setLoadedAt(now.toISOString());
        setFromCache(false);
        setFailed(false);
      })
      .catch(() => live && setFailed(true))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [enabled, refreshKey, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { data, loadedAt, fromCache, failed, loading, retry };
}

// ---------------------------------------------------------------------------------------------
// Wording (015 to 017). Dates are India time, as `dates.ts`.

const IST_MS = (5 * 60 + 30) * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ist = (v: string | Date) =>
  new Date((typeof v === 'string' ? Date.parse(v) : v.getTime()) + IST_MS);
const dayNumber = (d: Date) => Math.floor(d.getTime() / 86_400_000);
const WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

/** 015 V2: "Three things are waiting for you."; nothing at zero. */
export function waitingLine(n: number): string | null {
  if (n <= 0) return null;
  if (n === 1) return 'One thing is waiting for you.';
  return `${n <= 10 ? WORDS[n] : String(n)} things are waiting for you.`;
}

/** "14 Dec 2026" (015 V4, 016 V5). */
export function shortDate(v: string | Date): string {
  const d = ist(v);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** 015 V4: "Edited 2 hours ago", "Edited yesterday", then "Edited 14 Dec 2026". */
export function editedAgo(v: string, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(v)) / 60_000));
  const days = dayNumber(ist(now)) - dayNumber(ist(v));
  if (days <= 0) {
    if (minutes < 1) return 'Edited just now';
    if (minutes < 60)
      return minutes === 1 ? 'Edited a minute ago' : `Edited ${minutes} minutes ago`;
    const hours = Math.floor(minutes / 60);
    return hours === 1 ? 'Edited an hour ago' : `Edited ${hours} hours ago`;
  }
  if (days === 1) return 'Edited yesterday';
  return `Edited ${shortDate(v)}`;
}

/** 015 V6: "active today", "active this week", "active this month", "active last month". */
export function activeWhen(v: string, now: Date = new Date()): string {
  const a = ist(v);
  const b = ist(now);
  const days = dayNumber(b) - dayNumber(a);
  if (days <= 0) return 'active today';
  if (days < 7) return 'active this week';
  const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  if (months === 0) return 'active this month';
  if (months === 1) return 'active last month';
  return `active in ${MONTHS[a.getUTCMonth()]} ${a.getUTCFullYear()}`;
}

/** 017 V5: "last loaded today", "last loaded yesterday", "last loaded 14 Dec 2026". */
export function lastLoaded(v: string, now: Date = new Date()): string {
  const days = dayNumber(ist(now)) - dayNumber(ist(v));
  if (days <= 0) return 'last loaded today';
  if (days === 1) return 'last loaded yesterday';
  return `last loaded ${shortDate(v)}`;
}

const ROLE: Record<ProjectRole, string> = {
  owner: 'Owner',
  editor: 'Editor',
  commenter: 'Commenter',
  viewer: 'Viewer',
  professional: 'Professional',
};
export const roleWord = (r: ProjectRole) => ROLE[r];
