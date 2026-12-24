import { describe, expect, it } from 'vitest';
import { stageAmounts } from './project-milestones.store';

/** INT-06 AC-2: the one calculation behind the preview a homeowner reads and the stages written. */
const shares = (...percents: number[]) =>
  percents.map((p) => ({ basis: 'percent', percent: p.toFixed(2), amount_paise: null }));

describe('stage amounts for an agreed total', () => {
  it.each([
    ['the example quote', 9_000_000, [40, 60]],
    ['thirds of an odd total', 100_001, [33.33, 33.33, 33.34]],
    ['three equal shares that round', 77_777, [33.33, 33.33, 33.34]],
    ['halves of one paisa over', 90_001, [50, 50]],
    ['seven shares', 14_632_001, [14.28, 14.28, 14.28, 14.28, 14.28, 14.28, 14.32]],
    ['a large total', 9_999_999_999, [12.5, 37.5, 25, 25]],
    ['one stage', 1_180_003, [100]],
    ['a fee option with tax', 1_180_000, [10, 40, 40, 10]],
    ['a prime number of paise', 7_919, [20, 30, 50]],
    ['one paisa over three stages', 1, [33.33, 33.33, 33.34]],
    ['a quarter that ends in half a paisa', 90_002, [25, 25, 25, 25]],
    ['a tiny last stage', 23_600_007, [49.99, 50, 0.01]],
  ] as const)('%s adds up to it exactly', (_name, total, percents) => {
    const { amounts_paise, issues } = stageAmounts(shares(...percents), total);
    expect(amounts_paise.reduce((a, b) => a + b, 0)).toBe(total);
    expect(amounts_paise.every((p) => Number.isInteger(p) && p >= 0)).toBe(true);
    expect(issues).toEqual([]);
  });

  it('gives Rs 36,000 and Rs 54,000 of Rs 90,000 at 40% and 60%', () => {
    expect(stageAmounts(shares(40, 60), 9_000_000).amounts_paise).toEqual([3_600_000, 5_400_000]);
  });

  it('keeps an amount typed as a figure', () => {
    const fixed = { basis: 'fixed', percent: null, amount_paise: '2500000' };
    expect(stageAmounts([fixed, ...shares(50)], 9_000_000).amounts_paise).toEqual([
      2_500_000, 4_500_000,
    ]);
  });
});
