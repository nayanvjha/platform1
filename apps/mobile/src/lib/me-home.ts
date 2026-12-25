import { MeHome, MeHomeMore, type ProjectRole } from '@tatva/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { z } from 'zod';
import { api } from './api';
import { localised } from './i18n';
import { readCache, writeCache } from './offline-cache';

/**
 * R-05-home (015, 016, 017): the signed-in Home's one read, `GET /me/home`, with an offline copy.
 *
 * The copy lives in `offline-cache.ts`, which is per account, wiped at sign-out and kept 24 hours,
 * so 017's "Showing what was loaded" also works after the app was closed and reopened offline.
 */

export const meHomeApi = {
  read: () => api.request('/me/home', { schema: MeHome, screenId: 'H-10' }),
  more: () => api.request('/me/home/more', { schema: MeHomeMore, screenId: 'P-10' }),
};

const CACHE_KEY = 'me-home';

const MORE_CACHE_KEY = 'me-home-more';

interface HomeRead<T> {
  data: T | null;
  /** When `data` was fetched (now, or when the offline copy was saved). */
  loadedAt: string | null;
  /** `data` is the offline copy, not this visit's answer. */
  fromCache: boolean;
  /** The last read failed; `data` (if any) is older. */
  failed: boolean;
  retry: () => void;
}
export type MeHomeRead = HomeRead<MeHome>;

/** `schema` and `read` must be module constants: a new one each render would read again. */
function useHomeRead<T>(
  key: string,
  schema: z.ZodType<T>,
  read: () => Promise<T>,
  enabled: boolean,
  refreshKey: number,
  ask = true,
): HomeRead<T> {
  const [data, setData] = useState<T | null>(null);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const haveLive = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    // The copy first, so an offline open shows the last home at once (017); a live answer wins.
    void readCache(key, schema).then((c) => {
      if (!live || !c || haveLive.current) return;
      setData(c.value);
      setLoadedAt(c.savedAt);
      setFromCache(true);
    });
    if (!ask) return () => void (live = false);
    // Through a resolved promise, so a stubbed client that returns nothing only means no answer.
    Promise.resolve()
      .then(read)
      .then((home) => {
        if (!live) return;
        haveLive.current = true;
        const now = new Date();
        writeCache(key, home, now);
        setData(home);
        setLoadedAt(now.toISOString());
        setFromCache(false);
        setFailed(false);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [key, schema, read, enabled, refreshKey, attempt, ask]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { data, loadedAt, fromCache, failed, retry };
}

export const useMeHome = (enabled: boolean, refreshKey = 0): MeHomeRead =>
  useHomeRead(CACHE_KEY, MeHome, meHomeApi.read, enabled, refreshKey);

/** 088 and 016: the professional Home's later blocks, `GET /me/home/more`. */
export const useMeHomeMore = (
  enabled: boolean,
  refreshKey = 0,
  /** False shows the kept copy and leaves the server for later. */
  ask = true,
): HomeRead<MeHomeMore> =>
  useHomeRead(MORE_CACHE_KEY, MeHomeMore, meHomeApi.more, enabled, refreshKey, ask);

// ---------------------------------------------------------------------------------------------
// Wording (015 to 017). Dates are India time, as `dates.ts`.

const IST_MS = (5 * 60 + 30) * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ist = (v: string | Date) =>
  new Date((typeof v === 'string' ? Date.parse(v) : v.getTime()) + IST_MS);
const dayNumber = (d: Date) => Math.floor(d.getTime() / 86_400_000);
/** Hindi follows design 114 (TODO(P3.1-hi-review)); month names stay as the design writes them. */
const WORDS_FOR_TIME = localised({
  en: {
    waiting: (n: number) =>
      n === 1
        ? 'One thing is waiting for you.'
        : `${n <= 10 ? WORDS[n] : String(n)} things are waiting for you.`,
    editedNow: 'Edited just now',
    editedMinutes: (n: number) => (n === 1 ? 'Edited a minute ago' : `Edited ${n} minutes ago`),
    editedHours: (n: number) => (n === 1 ? 'Edited an hour ago' : `Edited ${n} hours ago`),
    editedYesterday: 'Edited yesterday',
    editedOn: (date: string) => `Edited ${date}`,
    activeToday: 'active today',
    activeWeek: 'active this week',
    activeMonth: 'active this month',
    activeLastMonth: 'active last month',
    activeIn: (month: string) => `active in ${month}`,
    loadedToday: 'last loaded today',
    loadedYesterday: 'last loaded yesterday',
    loadedOn: (date: string) => `last loaded ${date}`,
    role: {
      owner: 'Owner',
      editor: 'Editor',
      commenter: 'Commenter',
      viewer: 'Viewer',
      professional: 'Professional',
    },
  },
  hi: {
    waiting: (n: number) =>
      n === 1
        ? 'एक काम आपका इंतज़ार कर रहा है।'
        : `${n <= 10 ? HINDI_WORDS[n] : String(n)} काम आपका इंतज़ार कर रहे हैं।`,
    editedNow: 'अभी बदला गया',
    editedMinutes: (n: number) => `${n} मिनट पहले बदला गया`,
    editedHours: (n: number) => `${n} घंटे पहले बदला गया`,
    editedYesterday: 'कल बदला गया',
    editedOn: (date: string) => `${date} को बदला गया`,
    activeToday: 'आज सक्रिय',
    activeWeek: 'इस हफ़्ते सक्रिय',
    activeMonth: 'इस महीने सक्रिय',
    activeLastMonth: 'पिछले महीने सक्रिय',
    activeIn: (month: string) => `${month} में सक्रिय`,
    loadedToday: 'आज लोड हुआ',
    loadedYesterday: 'कल लोड हुआ',
    loadedOn: (date: string) => `${date} को लोड हुआ`,
    role: {
      owner: 'मालिक',
      editor: 'संपादक',
      commenter: 'टिप्पणीकार',
      viewer: 'दर्शक',
      professional: 'प्रोफ़ेशनल',
    },
  },
});
const HINDI_WORDS = ['', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस'];
const WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

/** 015 V2: "Three things are waiting for you."; nothing at zero. */
export function waitingLine(n: number): string | null {
  if (n <= 0) return null;
  return WORDS_FOR_TIME.waiting(n);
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
    if (minutes < 1) return WORDS_FOR_TIME.editedNow;
    if (minutes < 60) return WORDS_FOR_TIME.editedMinutes(minutes);
    return WORDS_FOR_TIME.editedHours(Math.floor(minutes / 60));
  }
  if (days === 1) return WORDS_FOR_TIME.editedYesterday;
  return WORDS_FOR_TIME.editedOn(shortDate(v));
}

/** 015 V6: "active today", "active this week", "active this month", "active last month". */
export function activeWhen(v: string, now: Date = new Date()): string {
  const a = ist(v);
  const b = ist(now);
  const days = dayNumber(b) - dayNumber(a);
  if (days <= 0) return WORDS_FOR_TIME.activeToday;
  if (days < 7) return WORDS_FOR_TIME.activeWeek;
  const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  if (months === 0) return WORDS_FOR_TIME.activeMonth;
  if (months === 1) return WORDS_FOR_TIME.activeLastMonth;
  return WORDS_FOR_TIME.activeIn(`${MONTHS[a.getUTCMonth()]} ${a.getUTCFullYear()}`);
}

/** 017 V5: "last loaded today", "last loaded yesterday", "last loaded 14 Dec 2026". */
export function lastLoaded(v: string, now: Date = new Date()): string {
  const days = dayNumber(ist(now)) - dayNumber(ist(v));
  if (days <= 0) return WORDS_FOR_TIME.loadedToday;
  if (days === 1) return WORDS_FOR_TIME.loadedYesterday;
  return WORDS_FOR_TIME.loadedOn(shortDate(v));
}

export const roleWord = (r: ProjectRole) => WORDS_FOR_TIME.role[r];
