import { describe, expect, it } from 'vitest';
import { compareLeads, derivedStage, leadStage, ratePercent, replyDue } from './pipeline-rules';

const at = (d: string) => new Date(`2026-12-${d}T00:00:00Z`);
const base = {
  status: 'new' as const,
  firstReplyAt: null,
  estimateSentAt: null,
  jobAccepted: false,
  declinedAt: null,
  jobCancelledAt: null,
};

describe('derivedStage', () => {
  it('moves by facts only', () => {
    expect(derivedStage(base)).toBe('new');
    expect(derivedStage({ ...base, firstReplyAt: at('01') })).toBe('contacted');
    expect(derivedStage({ ...base, firstReplyAt: at('01'), estimateSentAt: at('02') })).toBe(
      'quote_sent',
    );
    expect(derivedStage({ ...base, jobAccepted: true, estimateSentAt: at('02') })).toBe('won');
    expect(derivedStage({ ...base, status: 'declined' })).toBe('lost');
    expect(derivedStage({ ...base, jobCancelledAt: at('03'), estimateSentAt: at('02') })).toBe(
      'lost',
    );
  });
});

describe('a hand move and newer facts', () => {
  const visit = { stage: 'site_visit' as const, at: at('05') };
  it('stands against older facts and a first reply', () => {
    expect(leadStage({ ...base, estimateSentAt: at('04') }, visit)).toEqual({
      stage: 'site_visit',
      manual: true,
    });
    expect(leadStage({ ...base, firstReplyAt: at('06') }, visit).stage).toBe('site_visit');
  });
  it('gives way to a later estimate, decline, cancelled or accepted job', () => {
    expect(leadStage({ ...base, estimateSentAt: at('06') }, visit)).toEqual({
      stage: 'quote_sent',
      manual: false,
    });
    expect(leadStage({ ...base, status: 'declined', declinedAt: at('06') }, visit).stage).toBe(
      'lost',
    );
    expect(leadStage({ ...base, jobCancelledAt: at('06') }, visit).stage).toBe('lost');
    expect(leadStage({ ...base, jobAccepted: true }, visit).stage).toBe('won');
  });
  it('sets Contacted on a first reply only while still New', () => {
    expect(
      leadStage({ ...base, firstReplyAt: at('06') }, { stage: 'new', at: at('05') }).stage,
    ).toBe('contacted');
  });
});

describe('replyDue', () => {
  it('is due after 24 hours of waiting, and only then', () => {
    const since = at('18');
    expect(replyDue(since, new Date('2026-12-18T23:59:00Z'))).toBe(false);
    expect(replyDue(since, new Date('2026-12-19T00:01:00Z'))).toBe(true);
    expect(replyDue(null, at('30'))).toBe(false);
  });
});

describe('ordering and rate', () => {
  it('puts those waiting first, longest first, then the rest by oldest activity', () => {
    const rows = [
      { waitingSince: null, lastAt: at('02') },
      { waitingSince: at('10'), lastAt: at('10') },
      { waitingSince: null, lastAt: at('01') },
      { waitingSince: at('05'), lastAt: at('11') },
    ];
    expect([...rows].sort(compareLeads)).toEqual([rows[3], rows[1], rows[2], rows[0]]);
  });
  it('hides the rate below the sample minimum', () => {
    expect(ratePercent(9, 9, 10)).toBeNull();
    expect(ratePercent(7, 10, 10)).toBe(70);
    expect(ratePercent(14, 14, 10)).toBe(100);
  });
});
