import { resetLocale, setLocaleOverride } from '@/lib/i18n';
import { MOODBOARD, MOODBOARD_BRIEF } from './copy';

/** MB-02 FR-7: the start row and the brief sheet are in the copy catalogue, in both languages. */
const read = () =>
  [MOODBOARD, MOODBOARD_BRIEF].map((words) =>
    Object.fromEntries(
      Object.entries(words).map(([k, v]) => [k, typeof v === 'string' ? v : typeof v]),
    ),
  );
beforeEach(() => resetLocale());
afterAll(() => resetLocale());

it('reads as before in English', async () => {
  await setLocaleOverride('en');
  expect(MOODBOARD.newButton).toBe('New moodboard');
  expect(MOODBOARD.savingTo('Living')).toBe('Saving to: Living');
});

it('every sentence of the start row and the brief has Hindi words', async () => {
  await setLocaleOverride('en');
  const en = read();
  await setLocaleOverride('hi');
  const hi = read();
  expect(hi.map((w) => Object.keys(w))).toEqual(en.map((w) => Object.keys(w)));
  const same = hi.flatMap((w, i) =>
    Object.entries(w).filter(
      ([k, v]) => /[a-z]/i.test(v) && v !== 'function' && v !== 'object' && v === en[i]![k],
    ),
  );
  expect(same).toEqual([]);
  expect(MOODBOARD.savingTo('Living')).toContain('Living');
  expect(MOODBOARD.savingTo('Living')).toMatch(/[\u0900-\u097F]/);
});
