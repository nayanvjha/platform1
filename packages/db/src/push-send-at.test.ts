import { describe, expect, it } from 'vitest';
import { pushSendAt } from './push';

/** INT-08 FR-7: the one rule both push writers use. */
const night = new Date('2026-12-23T17:30:00Z'); // 23:00 in India
const day = new Date('2026-12-23T06:30:00Z'); // 12:00 in India
const run = (enabled: boolean) => () => Promise.resolve([{ enabled }]);

describe('when a push may first go', () => {
  it('holds a job notice at night until 08:00 while the switch is on', async () => {
    expect((await pushSendAt(run(true), 'NTF-93', night)).toISOString()).toBe(
      '2026-12-24T02:30:00.000Z',
    );
  });
  it('sends at once when the switch is off, by day, and for messages and security', async () => {
    expect(await pushSendAt(run(false), 'NTF-93', night)).toBe(night);
    expect(await pushSendAt(run(true), 'NTF-93', day)).toBe(day);
    for (const code of ['NTF-16', 'NTF-17', 'NTF-33', 'NTF-35'])
      expect(await pushSendAt(run(true), code, night), code).toBe(night);
  });
});
