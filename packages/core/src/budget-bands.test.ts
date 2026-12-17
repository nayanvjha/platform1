import { describe, expect, it } from 'vitest';
import {
  amountInPaise,
  bandForAmount,
  computeBudgetBands,
  type BandWindows,
  type TracedTotal,
} from './budget-bands';

/** Made-up figures for the sums only: never a price Tatva shows. */
const WINDOWS: BandWindows = {
  essential: { from: 0, to: 25 },
  comfort: { from: 25, to: 50 },
  premium: { from: 50, to: 90 },
  luxury: { from: 90, to: 100 },
};
const total = (room_type: string, n: number, total_paise: number): TracedTotal => ({
  quotation_id: `${room_type}-${String(n).padStart(2, '0')}`,
  room_type,
  total_paise,
});
const TEN = Array.from({ length: 10 }, (_, i) => total('bedroom', i + 1, (i + 1) * 100));

describe('computeBudgetBands', () => {
  it('takes each share of the sorted totals, with the count and the quotations it rests on', () => {
    const { bedroom } = computeBudgetBands(TEN, WINDOWS, 10);
    expect(bedroom).toEqual({
      essential: {
        min_paise: 100,
        max_paise: 300,
        quotation_count: 3,
        source_ids: ['bedroom-01', 'bedroom-02', 'bedroom-03'],
      },
      comfort: {
        min_paise: 300,
        max_paise: 500,
        quotation_count: 3,
        source_ids: ['bedroom-03', 'bedroom-04', 'bedroom-05'],
      },
      premium: {
        min_paise: 500,
        max_paise: 900,
        quotation_count: 5,
        source_ids: ['bedroom-05', 'bedroom-06', 'bedroom-07', 'bedroom-08', 'bedroom-09'],
      },
      luxury: {
        min_paise: 900,
        max_paise: 1000,
        quotation_count: 2,
        source_ids: ['bedroom-09', 'bedroom-10'],
      },
    });
  });

  it('gives the same bands whatever the order of the input', () => {
    const mixed = [...TEN].sort((a, b) => (a.total_paise % 7) - (b.total_paise % 7));
    expect(mixed).not.toEqual(TEN);
    expect(computeBudgetBands(mixed, WINDOWS, 10)).toEqual(computeBudgetBands(TEN, WINDOWS, 10));
  });

  it('gives a room with too few quotations no band, counting a quotation once', () => {
    const kitchens = [1, 2, 3].map((n) => total('kitchen', n, n * 100));
    const twice = [...TEN.slice(0, 5), ...TEN.slice(0, 5)];
    expect(Object.keys(computeBudgetBands([...TEN, ...kitchens], WINDOWS, 4))).toEqual(['bedroom']);
    expect(computeBudgetBands(twice, WINDOWS, 6)).toEqual({});
  });

  it('never mixes rooms', () => {
    const bands = computeBudgetBands([...TEN, total('kitchen', 1, 99_900)], WINDOWS, 1);
    expect(bands.bedroom!.luxury!.max_paise).toBe(1000);
    expect(bands.kitchen!.luxury!.source_ids).toEqual(['kitchen-01']);
  });
});

describe('bandForAmount', () => {
  const bands = computeBudgetBands(TEN, WINDOWS, 10);
  it('finds the band an amount falls in, and the lower one on the line between two', () => {
    expect(bandForAmount(200, 'bedroom', bands)).toBe('essential');
    expect(bandForAmount(300, 'bedroom', bands)).toBe('essential');
    expect(bandForAmount(301, 'bedroom', bands)).toBe('comfort');
    expect(bandForAmount(1000, 'bedroom', bands)).toBe('luxury');
  });

  it('says nothing about an amount outside the bands, between them, or for another room', () => {
    expect(bandForAmount(99, 'bedroom', bands)).toBeNull();
    expect(bandForAmount(1001, 'bedroom', bands)).toBeNull();
    expect(bandForAmount(200, 'kitchen', bands)).toBeNull();
    const { comfort: _gap, ...rest } = bands.bedroom!;
    expect(bandForAmount(400, 'bedroom', { bedroom: rest })).toBeNull();
  });
});

describe('amountInPaise', () => {
  it.each([
    ['3 lakh', 30_000_000],
    ['3 lakhs', 30_000_000],
    ['2.5 lac', 25_000_000],
    ['₹2,50,000', 25_000_000],
    ['Rs. 80k', 8_000_000],
    ['80 thousand', 8_000_000],
    ['1.2 crore', 1_200_000_000],
    ['1 cr', 1_000_000_000],
    ['inr 50000', 5_000_000],
    ['50000 rupees', 5_000_000],
    ['3 lakh rupees', 30_000_000],
  ])('%s', (text, paise) => {
    expect(amountInPaise(text)).toBe(paise);
  });

  it.each(['2 to 3 lakh', '2-3 lakh', 'lakh', '3 feet', ''])(
    '%j names no single amount',
    (text) => {
      expect(amountInPaise(text)).toBeNull();
    },
  );
});
