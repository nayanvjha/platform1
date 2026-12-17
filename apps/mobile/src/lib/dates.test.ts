import { P10_ENQUIRIES, ROW } from '@/components/messaging/copy';
import { dayLabel, formatDay, inboxTime, threadDayLabel, waitingAge } from './dates';
import { resetLocale, setLocaleOverride } from './i18n';

/** 114, 117: the words around a date follow the language; the date itself is written one way. */
const NOW = new Date('2026-12-17T06:30:00.000Z');
const hoursAgo = (n: number) => new Date(NOW.getTime() - n * 3_600_000).toISOString();

afterEach(() => resetLocale());

it('in English: Today, Yesterday, then the date', () => {
  expect(dayLabel(hoursAgo(1), NOW)).toBe('Today');
  expect(threadDayLabel(hoursAgo(24), NOW)).toBe('Yesterday');
  expect(waitingAge(hoursAgo(5), NOW)).toBe('5 h');
});

it('in Hindi the words change and "14 Dec 2026" stays, as the Hindi design writes it', async () => {
  await setLocaleOverride('hi');
  expect(dayLabel(hoursAgo(1), NOW)).toBe('आज');
  expect(dayLabel(hoursAgo(24), NOW)).toBe('कल');
  expect(threadDayLabel(hoursAgo(1), NOW)).toBe('आज');
  expect(threadDayLabel(hoursAgo(24), NOW)).toBe('कल');
  expect(inboxTime(hoursAgo(24), NOW)).toBe('कल');
  expect(waitingAge(hoursAgo(0.5), NOW)).toBe('30 मिनट');
  expect(waitingAge(hoursAgo(5), NOW)).toBe('5 घंटे');
  expect(waitingAge(hoursAgo(72), NOW)).toBe('3 दिन');
  expect(formatDay('2026-12-14T06:00:00.000Z')).toBe('Mon 14 Dec 2026');
});

it.each([
  ['the enquiry card on Home', () => P10_ENQUIRIES.age(waitingAge(hoursAgo(35), NOW))],
  ['an enquiry in Messages', () => ROW.waiting(waitingAge(hoursAgo(35), NOW))],
])('%s says the wait in one language', async (_where, words) => {
  expect(words()).toBe('Waiting 35 h');
  await setLocaleOverride('hi');
  expect(words()).toBe('इंतज़ार: 35 घंटे');
});
