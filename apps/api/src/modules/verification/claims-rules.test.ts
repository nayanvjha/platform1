import { MandatoryClaimsSetting, MANDATORY_CLAIMS_PROPOSED } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import {
  claimStateAfterSave,
  nextResubmit,
  requiredClaims,
} from '../professionals/professional-claims.service';

/** HZ-03 section 13: the pure claim rules on the professional's side. */
describe('claimStateAfterSave', () => {
  it('never answers verified, whatever the claim was (FR-2)', () => {
    for (const state of ['self_declared', 'submitted', 'verified', 'rejected'] as const)
      for (const value of ['CA/2019/1', 'CA/2020/2'])
        for (const submit of [true, false])
          expect(claimStateAfterSave({ state, value: 'CA/2019/1' }, value, submit)).not.toBe(
            'verified',
          );
  });
  it('sends a changed verified value back to staff even when it was only saved (FR-7)', () => {
    const cur = { state: 'verified', value: 'CA/2019/1' } as const;
    expect(claimStateAfterSave(cur, 'CA/2020/2', false)).toBe('submitted');
  });
  it('otherwise follows what the professional chose', () => {
    expect(claimStateAfterSave(null, 'x', false)).toBe('self_declared');
    expect(claimStateAfterSave({ state: 'rejected', value: 'x' }, 'x', true)).toBe('submitted');
  });
});

describe('nextResubmit: three times in 30 days (section 11)', () => {
  const day = 86_400_000;
  const start = new Date('2026-12-01T00:00:00.000Z');
  const at = (days: number) => new Date(start.getTime() + days * day);
  it('counts to three, refuses the fourth, and opens a new window after 30 days', () => {
    expect(nextResubmit(0, null, start)).toEqual({ resubmitCount: 1, resubmitSince: start });
    expect(nextResubmit(2, start, at(5))).toEqual({ resubmitCount: 3, resubmitSince: start });
    expect(nextResubmit(3, start, at(29))).toBeNull();
    expect(nextResubmit(3, start, at(30))).toEqual({ resubmitCount: 1, resubmitSince: at(30) });
  });
});

describe('requiredClaims: a setting, not code (D-MVX-04)', () => {
  it('asks registration trades for a COA number as proposed, and nobody for a GSTIN', () => {
    expect(requiredClaims(MANDATORY_CLAIMS_PROPOSED, true)).toEqual(['coa']);
    expect(requiredClaims(MANDATORY_CLAIMS_PROPOSED, false)).toEqual([]);
  });
  it('follows the row, each kind once, and refuses an unknown kind', () => {
    const s = { registration_trades: ['coa', 'gstin'], all_trades: ['gstin'] };
    expect(requiredClaims(MandatoryClaimsSetting.parse(s), true)).toEqual(['coa', 'gstin']);
    expect(requiredClaims(MandatoryClaimsSetting.parse(s), false)).toEqual(['gstin']);
    expect(MandatoryClaimsSetting.safeParse({ ...s, all_trades: ['licence'] }).success).toBe(false);
  });
});
