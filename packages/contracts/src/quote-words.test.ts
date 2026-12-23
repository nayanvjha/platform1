import { describe, expect, it } from 'vitest';
import {
  agreedPreview,
  formatInr,
  needsFeeOption,
  overOptions,
  QUOTE_WORDS,
  quoteUnstagedLine,
  unstagedLine,
  stageAmountsFor,
  stagesOpen,
  FEE_OPTION_REQUIRED,
  type QuoteDocument,
} from './index';

const m = (paise: number) => ({ paise, display: `p${paise}` });
const doc = (over: object = {}) =>
  ({
    status: 'sent',
    fee_options: [
      { fee_option_id: 'b', title: 'B', total: m(90), agreed: m(236), stages: [m(94), m(142)] },
    ],
    milestones: [
      { title: 'Start', amount: m(58), percent: 40, planned_date: '2027-01-04' },
      { title: 'Finish', amount: m(88), percent: 60 },
    ],
    totals: { total: m(146) },
    ...over,
  }) as unknown as Pick<QuoteDocument, 'status' | 'fee_options' | 'milestones' | 'totals'>;

describe('what accepting a quote agrees', () => {
  it('shows percentages, never amounts, until an option is chosen', () => {
    expect(stagesOpen(doc(), null)).toBe(true);
    expect(stageAmountsFor(doc(), null)).toEqual(['40%', '60%']);
    expect(agreedPreview(doc(), null)).toBeNull();
  });

  it("adds the chosen option to the quote's total, with the server's own stages", () => {
    expect(stagesOpen(doc(), 'b')).toBe(false);
    expect(stageAmountsFor(doc(), 'b')).toEqual(['p94', 'p142']);
    expect(agreedPreview(doc(), 'b')).toEqual({
      option: 'B',
      amount: m(236),
      parts: 'p146 for the quote and p90 for B',
      stages: [
        { title: 'Start', amount: m(94), planned_date: '2027-01-04' },
        { title: 'Finish', amount: m(142) },
      ],
      over: false,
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

  it('stays open for an older version nobody answered', () => {
    expect(stagesOpen(doc({ status: 'superseded' }), null)).toBe(true);
  });

  it('says what is in no stage, and never scales or caps', () => {
    const opt = (paise: number) =>
      doc({
        fee_options: [
          {
            fee_option_id: 'b',
            title: 'B',
            total: m(1),
            agreed: m(paise),
            stages: [m(36), m(54)],
          },
        ],
      });
    expect(quoteUnstagedLine(opt(90), 'b')).toBeNull();
    expect(quoteUnstagedLine(opt(150_090), 'b')).toBe(
      `${formatInr(150_000)} is not in any stage yet.`,
    );
    expect(quoteUnstagedLine(opt(150_090), null)).toBeNull();
    expect(quoteUnstagedLine(opt(80), 'b')).toBeNull();
    expect(agreedPreview(opt(80), 'b')).toMatchObject({ over: true, amount: m(80) });
    // With no options the quote's own total is what is agreed.
    expect(quoteUnstagedLine(doc({ fee_options: [], totals: { total: m(1_146) } }), null)).toBe(
      `${formatInr(1_000)} is not in any stage yet.`,
    );
    expect(unstagedLine(100, [])).toBeNull();
  });

  it('names every option a send was refused for', () => {
    expect(overOptions({ options: ['A', 2, 'C'] })).toEqual(['A', 'C']);
    expect(QUOTE_WORDS.stagesOverSend(['A', 'C'])).toContain('"A" and "C"');
    expect(QUOTE_WORDS.stagesOverSend([])).toContain('a fee option');
  });

  it('knows the refusal by its rule name only', () => {
    expect(needsFeeOption({ issues: [{ rule: FEE_OPTION_REQUIRED }] })).toBe(true);
    expect(needsFeeOption({ issues: [{ rule: 'unknown_fee_option' }, null] })).toBe(false);
    expect(needsFeeOption({})).toBe(false);
  });
});
