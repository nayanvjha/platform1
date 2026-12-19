import { describe, expect, it } from 'vitest';
import { compareLeads, derivedStage, ratePercent, replyDue } from './pipeline-rules';

const base = {
  status: 'new' as const,
  firstReplyAt: null,
  estimateSent: false,
  jobAccepted: false,
  jobCancelled: false,
};

describe('derivedStage', () => {
  it('moves by facts only', () => {
    expect(derivedStage(base)).toBe('new');
    expect(derivedStage({ ...base, firstReplyAt: new Date() })).toBe('contacted');
    expect(derivedStage({ ...base, firstReplyAt: new Date(), estimateSent: true })).toBe(
      'quote_sent',
    );
    expect(derivedStage({ ...base, jobAccepted: true, estimateSent: true })).toBe('won');
    expect(derivedStage({ ...base, status: 'declined' })).toBe('lost');
    expect(derivedStage({ ...base, jobCancelled: true, estimateSent: true })).toBe('lost');
  });
  it('never says site visit or negotiating on its own', () => {
    const all = [
      derivedStage(base),
      derivedStage({ ...base, firstReplyAt: new Date() }),
      derivedStage({ ...base, estimateSent: true }),
      derivedStage({ ...base, jobAccepted: true }),
      derivedStage({ ...base, status: 'declined' }),
    ];
    expect(all).not.toContain('site_visit');
    expect(all).not.toContain('negotiating');
  });
});

describe('replyDue', () => {
  const created = new Date('2026-12-18T00:00:00Z');
  it('is due after 24 hours without a reply, and only then', () => {
    expect(replyDue(base, created, new Date('2026-12-18T23:59:00Z'))).toBe(false);
    expect(replyDue(base, created, new Date('2026-12-19T00:01:00Z'))).toBe(true);
    expect(
      replyDue({ ...base, firstReplyAt: new Date() }, created, new Date('2026-12-30T00:00:00Z')),
    ).toBe(false);
    expect(
      replyDue({ ...base, status: 'declined' }, created, new Date('2026-12-30T00:00:00Z')),
    ).toBe(false);
  });
});

describe('ordering and rate', () => {
  it('puts unanswered first, oldest first', () => {
    const rows = [
      { replied: true, waitingSince: new Date('2026-12-01') },
      { replied: false, waitingSince: new Date('2026-12-10') },
      { replied: false, waitingSince: new Date('2026-12-05') },
    ];
    expect(
      [...rows].sort(compareLeads).map((r) => r.waitingSince.toISOString().slice(5, 10)),
    ).toEqual(['12-05', '12-10', '12-01']);
  });
  it('hides the rate below the sample minimum', () => {
    expect(ratePercent(9, 9, 10)).toBeNull();
    expect(ratePercent(7, 10, 10)).toBe(70);
    expect(ratePercent(14, 14, 10)).toBe(100);
  });
});
