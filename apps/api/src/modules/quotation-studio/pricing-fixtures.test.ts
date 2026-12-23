import { priceQuotation, type Discount, type PricedDraftLine } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { pricingInput } from './priced';

/**
 * INT-04 AC-1 (QX-2): quotes worked out by hand, in paise, through the same conversion the priced
 * draft uses. TEST FIXTURES only; every rate here is invented.
 */
type L = [
  method: 'unit' | 'area' | 'lump_sum',
  qty: number | [number, number] | null,
  rate: number,
  tax: number,
  discount?: Discount,
];

const line = ([method, qty, rate, tax, discount]: L, n: number) =>
  ({
    line_key: `l${n}`,
    room: 'Kitchen',
    pricing_method: method,
    quantity: typeof qty === 'number' ? qty : null,
    length: Array.isArray(qty) ? qty[0] : null,
    width: Array.isArray(qty) ? qty[1] : null,
    rate_paise: rate,
    discount: discount ?? null,
    tax_treatment: 'taxable',
    tax_rate_percent: tax,
  }) as PricedDraftLine & { line_key: string };

const price = (
  lines: L[],
  o: { mode?: 'exclusive' | 'inclusive'; place?: string; doc?: Discount; round?: boolean } = {},
) =>
  priceQuotation(
    pricingInput(
      lines.map(line),
      o.doc ?? null,
      {
        mode: o.mode ?? 'exclusive',
        supplier_state_code: '06',
        place_of_supply_state_code: o.place ?? '06',
      },
      o.round ?? false,
    ),
  );

const pct = (percent: number): Discount => ({ kind: 'percent', percent });
const off = (amount_paise: number): Discount => ({ kind: 'fixed', amount_paise });

// [name, lines, options, cgst, sgst, igst, total]
const FIXTURES: [string, L[], Parameters<typeof price>[1], number, number, number, number][] = [
  // 2 x 1,000.00 = 2,000.00; 18% = 360.00, half each.
  ['intra-state unit', [['unit', 2, 100_000, 18]], {}, 18_000, 18_000, 0, 236_000],
  // The same across states: all IGST.
  ['inter-state unit', [['unit', 2, 100_000, 18]], { place: '07' }, 0, 0, 36_000, 236_000],
  // 10 x 8 = 80 sq ft x 1,200.00 = 96,000.00; 9% = 8,640.00 twice.
  ['area', [['area', [10, 8], 120_000, 18]], {}, 864_000, 864_000, 0, 11_328_000],
  // 12.5 x 2.4 = 30 sq ft x 450.00 = 13,500.00; 5% = 675.00.
  ['area with decimals', [['area', [12.5, 2.4], 45_000, 5]], {}, 33_750, 33_750, 0, 1_417_500],
  ['lump sum', [['lump_sum', null, 5_000_000, 18]], {}, 450_000, 450_000, 0, 5_900_000],
  // 1,000.00 at 5% and 1,000.00 at 18%: 25.00 + 90.00 each way.
  [
    'mixed rates',
    [
      ['unit', 1, 100_000, 5],
      ['unit', 1, 100_000, 18],
    ],
    {},
    11_500,
    11_500,
    0,
    223_000,
  ],
  // 2,000.00 less 10% = 1,800.00; 18% = 324.00.
  ['line percent discount', [['unit', 2, 100_000, 18, pct(10)]], {}, 16_200, 16_200, 0, 212_400],
  // 2,000.00 less 250.00 = 1,750.00; 18% = 315.00.
  ['line fixed discount', [['unit', 2, 100_000, 18, off(25_000)]], {}, 15_750, 15_750, 0, 206_500],
  // 3,000.00 less 10% = 2,700.00; 18% = 486.00.
  [
    'document discount',
    [
      ['unit', 1, 100_000, 18],
      ['unit', 2, 100_000, 18],
    ],
    { doc: pct(10) },
    24_300,
    24_300,
    0,
    318_600,
  ],
  // 1,180.00 includes 18%: taxable 1,000.00, tax 180.00.
  ['inclusive', [['unit', 1, 118_000, 18]], { mode: 'inclusive' }, 9_000, 9_000, 0, 118_000],
  // 999.99 + 18% (179.9982 -> 180.00, 90.00 each) = 1,179.99 -> 1,180.00.
  ['round to the rupee', [['unit', 1, 99_999, 18]], { round: true }, 9_000, 9_000, 0, 118_000],
  // 3 x 333.33 = 999.99; 0% tax.
  ['zero rate', [['unit', 3, 33_333, 0]], {}, 0, 0, 0, 99_999],
  // 1.5 x 0.33 = 49.5 paise -> 50 paise; 0% tax.
  ['half paisa rounds up', [['unit', 1.5, 33, 0]], {}, 0, 0, 0, 50],
];

describe('hand-checked quotes', () => {
  it.each(FIXTURES)('%s', (_name, lines, options, cgst, sgst, igst, total) => {
    const p = price(lines, options);
    expect(p.issues).toEqual([]);
    expect([p.cgst_paise, p.sgst_paise, p.igst_paise, p.total_paise]).toEqual([
      cgst,
      sgst,
      igst,
      total,
    ]);
  });
});
