import { describe, expect, it } from 'vitest';
import {
  agreedPreview,
  needsFeeOption,
  stageAmountsFor,
  stagesOpen,
  FEE_OPTION_REQUIRED,
  type QuoteDocument,
} from './index';

const m = (paise: number) => ({ paise, display: `p${paise}` });
const doc = (over: object = {}) =>
  ({
    status: 'sent',
    fee_options: [{ fee_option_id: 'b', title: 'B', total: m(90), stages: [m(36), m(54)] }],
    milestones: [
      { title: 'Start', amount: m(58), percent: 40, planned_date: '2027-01-04' },
      { title: 'Finish', amount: m(88), percent: 60 },
    ],
    ...over,
  }) as unknown as Pick<QuoteDocument, 'status' | 'fee_options' | 'milestones'>;

describe('what accepting a quote agrees', () => {
  it('shows percentages, never amounts, until an option is chosen', () => {
    expect(stagesOpen(doc(), null)).toBe(true);
    expect(stageAmountsFor(doc(), null)).toEqual(['40%', '60%']);
    expect(agreedPreview(doc(), null)).toBeNull();
  });

  it("shows the chosen option's total and the server's own stages", () => {
    expect(stagesOpen(doc(), 'b')).toBe(false);
    expect(stageAmountsFor(doc(), 'b')).toEqual(['p36', 'p54']);
    expect(agreedPreview(doc(), 'b')).toEqual({
      option: 'B',
      amount: m(90),
      stages: [
        { title: 'Start', amount: m(36), planned_date: '2027-01-04' },
        { title: 'Finish', amount: m(54) },
      ],
    });
  });

  it("never falls back to the quote's own amounts when an option came without stages", () => {
    const old = doc({ fee_options: [{ fee_option_id: 'b', title: 'B', total: m(90) }] });
    expect(stageAmountsFor(old, 'b')).toEqual(['40%', '60%']);
    expect(agreedPreview(old, 'b')).toBeNull();
  });

  it('keeps the quote amounts with no options, or once accepted without one', () => {
    expect(stageAmountsFor(doc({ fee_options: [] }), null)).toEqual(['p58', 'p88']);
    expect(stageAmountsFor(doc({ status: 'accepted' }), null)).toEqual(['p58', 'p88']);
  });

  it('knows the refusal by its rule name only', () => {
    expect(needsFeeOption({ issues: [{ rule: FEE_OPTION_REQUIRED }] })).toBe(true);
    expect(needsFeeOption({ issues: [{ rule: 'unknown_fee_option' }, null] })).toBe(false);
    expect(needsFeeOption({})).toBe(false);
  });
});
