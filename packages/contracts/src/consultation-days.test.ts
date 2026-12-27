import { describe, expect, it } from 'vitest';
import { consultationDayOk, consultationDays } from './consultation';

/** HZ-09 section 6: Today, Tomorrow, Weekend, and any other day up to 90 days ahead. */
describe('the quick days of a consultation time', () => {
  it.each([
    // A weekend day that is not already Today or Tomorrow, named.
    ['2026-12-23', '2026-12-26', 'Weekend, Saturday 26'], // Wednesday
    ['2026-12-25', '2026-12-27', 'Weekend, Sunday 27'], // Friday: tomorrow is Saturday
    ['2026-12-26', '2027-01-02', 'Weekend, Saturday 2'], // Saturday
    ['2026-12-27', '2027-01-02', 'Weekend, Saturday 2'], // Sunday
  ])('from %s the weekend is %s', (today, date, label) => {
    const days = consultationDays(today);
    expect(days.map((d) => d.key)).toEqual(['today', 'tomorrow', 'weekend']);
    expect(days[2]).toEqual({ key: 'weekend', date, label });
    expect(new Set(days.map((d) => d.date)).size).toBe(3);
  });

  it('takes a typed day from today to 90 days ahead, over a year end', () => {
    expect(consultationDays('2026-12-31')[1]!.date).toBe('2027-01-01');
    expect(consultationDayOk('2026-12-27', '2026-12-27')).toBe(true);
    expect(consultationDayOk('2026-12-26', '2026-12-27')).toBe(false);
    expect(consultationDayOk('2027-03-27', '2026-12-27')).toBe(true);
    expect(consultationDayOk('2027-03-28', '2026-12-27')).toBe(false);
  });
});
