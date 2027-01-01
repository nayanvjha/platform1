import { describe, expect, it } from 'vitest';
import {
  consultationDayOk,
  consultationDays,
  consultationPartFor,
  consultationPartsLeft,
} from './consultation';

/** HZ-09 section 6: Today, Tomorrow, Weekend, and any other day up to 90 days ahead. */
describe('the quick days of a consultation time', () => {
  it.each([
    // A weekend day that is not already Today or Tomorrow, named.
    ['2026-12-23', '2026-12-26', 'Weekend, Saturday 26'], // Wednesday
    ['2026-12-25', '2026-12-27', 'Weekend, Sunday 27'], // Friday: tomorrow is Saturday
    ['2026-12-26', '2027-01-02', 'Weekend, Saturday 2'], // Saturday
    ['2026-12-27', '2027-01-02', 'Weekend, Saturday 2'], // Sunday
  ])('from %s the weekend is %s', (today, date, label) => {
    const days = consultationDays(today, new Date(`${today}T04:00:00Z`));
    expect(days.map((d) => d.key)).toEqual(['today', 'tomorrow', 'weekend']);
    expect(days[2]).toEqual({ key: 'weekend', date, label });
    expect(new Set(days.map((d) => d.date)).size).toBe(3);
  });

  it('takes a typed day from today to 90 days ahead, over a year end', () => {
    expect(consultationDays('2026-12-31', new Date('2026-12-31T04:00:00Z'))[1]!.date).toBe(
      '2027-01-01',
    );
    expect(consultationDayOk('2026-12-27', '2026-12-27')).toBe(true);
    expect(consultationDayOk('2026-12-26', '2026-12-27')).toBe(false);
    expect(consultationDayOk('2027-03-27', '2026-12-27')).toBe(true);
    expect(consultationDayOk('2027-03-28', '2026-12-27')).toBe(false);
  });

  // India is 5.5 hours ahead: 06:30Z is 12:00, 11:30Z is 17:00, 15:30Z is 21:00.
  it.each([
    ['2026-12-28T04:30:00Z', ['morning', 'afternoon', 'evening']],
    ['2026-12-28T06:30:00Z', ['afternoon', 'evening']],
    ['2026-12-28T11:30:00Z', ['evening']],
    ['2026-12-28T15:30:00Z', []],
  ])('at %s today offers %j, and tomorrow the whole day', (now, left) => {
    expect(consultationPartsLeft('2026-12-28', new Date(now))).toEqual(left);
    expect(consultationPartsLeft('2026-12-29', new Date(now))).toHaveLength(3);
  });

  it('a part that is over gives way to the next one, and Today goes when nothing of it is left', () => {
    const noon = new Date('2026-12-28T07:00:00Z');
    expect(consultationPartFor('2026-12-28', 'morning', noon)).toBe('afternoon');
    expect(consultationPartFor('2026-12-28', 'evening', noon)).toBe('evening');
    expect(consultationPartFor('2026-12-29', 'morning', noon)).toBe('morning');
    const late = consultationDays('2026-12-28', new Date('2026-12-28T17:00:00Z'));
    expect(late.map((d) => d.key)).toEqual(['tomorrow', 'weekend']);
  });
});
