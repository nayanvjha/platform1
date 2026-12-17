/**
 * Dates and times as the design sheets write them, always in India time (IST, UTC+5:30, no
 * daylight saving): "Sun 18 Oct 2026" and "5:00 pm". Built by hand rather than with
 * toLocaleString so every engine (Hermes, Node in tests) prints the same thing.
 */
import { localised } from './i18n';

/**
 * 114, 117: the words around a date follow the language. Month and day names, digits and am/pm
 * stay as they are, because the Hindi design writes "14 Dec 2026" too (TODO(P3.1-hi-review)).
 */
const WORDS = localised({
  en: {
    today: 'Today',
    yesterday: 'Yesterday',
    minutes: (n: number) => `${n} min`,
    hours: (n: number) => `${n} h`,
    days: (n: number) => `${n} d`,
  },
  hi: {
    today: 'आज',
    yesterday: 'कल',
    minutes: (n: number) => `${n} मिनट`,
    hours: (n: number) => `${n} घंटे`,
    days: (n: number) => `${n} दिन`,
  },
});

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function ist(value: string | Date): Date {
  const ms = typeof value === 'string' ? Date.parse(value) : value.getTime();
  return new Date(ms + IST_OFFSET_MS);
}

/** "Sun 18 Oct 2026". */
export function formatDay(value: string | Date): string {
  const d = ist(value);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "5:00 pm", lower case, no leading zero on the hour. */
export function formatTime(value: string | Date): string {
  const d = ist(value);
  const h = d.getUTCHours();
  const m = String(d.getUTCMinutes()).padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'am' : 'pm'}`;
}

function sameIstDay(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

/**
 * A day separator with the full date (51.4): "Today", "Yesterday", then "Fri 2 Oct 2026". Used by
 * the activity list (026), which shows it uppercased and needs the year. The thread uses
 * `threadDayLabel`.
 */
export function dayLabel(value: string | Date, now: Date = new Date()): string {
  const d = ist(value);
  const today = ist(now);
  if (sameIstDay(d, today)) return WORDS.today;
  if (sameIstDay(d, new Date(today.getTime() - 86_400_000))) return WORDS.yesterday;
  return formatDay(value);
}

/**
 * A thread's day separator (design parity R-01b, 079 V2): "Today", "Yesterday", then "12 Nov",
 * keeping the year only when it is not this one. Separate from `dayLabel`, which the activity list
 * (026) also uses and which must keep its full form there.
 */
export function threadDayLabel(value: string | Date, now: Date = new Date()): string {
  const d = ist(value);
  const today = ist(now);
  if (sameIstDay(d, today)) return WORDS.today;
  if (sameIstDay(d, new Date(today.getTime() - 86_400_000))) return WORDS.yesterday;
  const short = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return d.getUTCFullYear() === today.getUTCFullYear() ? short : `${short} ${d.getUTCFullYear()}`;
}

/** An inbox row's time (51.1): "4:12 pm" today, "Yesterday", then "Sat 3 Oct" (the year when it differs). */
export function inboxTime(value: string | Date, now: Date = new Date()): string {
  const d = ist(value);
  const today = ist(now);
  if (sameIstDay(d, today)) return formatTime(value);
  if (sameIstDay(d, new Date(today.getTime() - 86_400_000))) return WORDS.yesterday;
  const short = `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return d.getUTCFullYear() === today.getUTCFullYear() ? short : `${short} ${d.getUTCFullYear()}`;
}

/**
 * How long an enquiry has waited (M-01 New enquiries, P-10): "40 min", "5 h", then "3 d"
 * (days PROPOSED). Neutral words, never a countdown.
 */
export function waitingAge(since: string | Date, now: Date = new Date()): string {
  const minutes = Math.max(1, Math.floor((now.getTime() - new Date(since).getTime()) / 60_000));
  if (minutes < 60) return WORDS.minutes(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return WORDS.hours(hours);
  return WORDS.days(Math.floor(hours / 24));
}

/** A notice's time (C-15): "4:12 pm" today, then "Sat 3 Oct" (the year when it differs); no "Yesterday". */
export function noticeTime(value: string | Date, now: Date = new Date()): string {
  const d = ist(value);
  const today = ist(now);
  if (sameIstDay(d, today)) return formatTime(value);
  const short = `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return d.getUTCFullYear() === today.getUTCFullYear() ? short : `${short} ${d.getUTCFullYear()}`;
}

/** Whether a notice falls under "Today" in A-13 (IST). */
export function isTodayIst(value: string | Date, now: Date = new Date()): boolean {
  return sameIstDay(ist(value), ist(now));
}
