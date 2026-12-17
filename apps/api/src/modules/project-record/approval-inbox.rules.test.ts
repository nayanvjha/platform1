import type { ApprovalInboxItem } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { byNewest, inboxListOf } from './approval-inbox.rules';

const live = {
  kind: 'estimate' as const,
  status: 'proposed' as const,
  blocked: false,
  left: false,
};

const item = (at: string, job: string, milestone: string | null = null): ApprovalInboxItem => ({
  kind: milestone ? 'milestone' : 'estimate',
  job_id: job,
  job_title: 'Kitchen',
  counterpart_name: 'Meera Nair',
  version: 1,
  change: false,
  total_paise: milestone ? null : 100,
  milestone_id: milestone,
  milestone_title: milestone ? 'Tiling' : null,
  at,
});

describe('P2.17 approvals inbox rules', () => {
  it('a decision waits on the homeowner and is an open request for the professional', () => {
    expect(inboxListOf(live, 'homeowner')).toBe('waiting');
    expect(inboxListOf(live, 'professional')).toBe('open');
    expect(inboxListOf({ ...live, kind: 'milestone', status: 'active' }, 'homeowner')).toBe(
      'waiting',
    );
  });

  it('drops what the accept or confirm route would refuse', () => {
    expect(inboxListOf({ ...live, blocked: true }, 'homeowner')).toBeNull();
    expect(inboxListOf({ ...live, left: true }, 'homeowner')).toBeNull();
    for (const status of ['handover', 'closed', 'cancelled'] as const)
      expect(inboxListOf({ ...live, status }, 'homeowner')).toBeNull();
  });

  it('a handover is taken only while the job is in handover', () => {
    const asked = { ...live, kind: 'handover' as const, status: 'handover' as const };
    expect(inboxListOf(asked, 'homeowner')).toBe('waiting');
    expect(inboxListOf(asked, 'professional')).toBe('open');
    expect(inboxListOf({ ...asked, blocked: true }, 'homeowner')).toBeNull();
    expect(inboxListOf({ ...asked, left: true }, 'homeowner')).toBeNull();
    for (const status of ['active', 'closed'] as const)
      expect(inboxListOf({ ...asked, status }, 'homeowner')).toBeNull();
  });

  it('orders newest first with a stable tie-break', () => {
    const a = item('2026-12-10T10:00:00.000Z', 'b');
    const b = item('2026-12-12T10:00:00.000Z', 'a');
    const c = item('2026-12-10T10:00:00.000Z', 'a', 'm');
    expect([a, b, c].sort(byNewest)).toEqual([b, c, a]);
  });
});
