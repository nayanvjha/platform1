import { describe, expect, it } from 'vitest';
import {
  GST_STATE_CHOICES,
  GST_STATES,
  allocateProportionally,
  amountInWords,
  areaQuantity,
  feeAmountPaise,
  financialYear,
  formatInr,
  type GstContext,
  type PricedLineInput,
  priceFeeOption,
  priceQuotation,
  QuotationPricingInput,
  quotationNumber,
  resolveMilestones,
  stateCodeFromGstin,
} from './quotation-engine';

const INTRA: GstContext = {
  mode: 'exclusive',
  supplier_state_code: '27',
  place_of_supply_state_code: '27',
};
const INTER: GstContext = {
  mode: 'exclusive',
  supplier_state_code: '27',
  place_of_supply_state_code: '29',
};
const T18 = { treatment: 'taxable' as const, rate_percent: 18 };

function line(
  p: Partial<PricedLineInput> & Pick<PricedLineInput, 'key' | 'method' | 'rate_paise'>,
): PricedLineInput {
  return { room: null, quantity: null, length: null, width: null, discount: null, tax: T18, ...p };
}

/** Three methods, a line discount and a document discount, all with hand-worked values. */
const SAMPLE = {
  lines: [
    // 12.5 x 10.25 = 128.125 -> 128.13 sq ft; x Rs 150 = Rs 19,219.50
    line({
      key: 'floor',
      room: 'Living',
      method: 'area',
      length: 12.5,
      width: 10.25,
      rate_paise: 15_000,
    }),
    // 3 x Rs 25,000 = Rs 75,000; less 10% = Rs 67,500
    line({
      key: 'wardrobe',
      room: 'Bedroom',
      method: 'unit',
      quantity: 3,
      rate_paise: 2_500_000,
      discount: { kind: 'percent', percent: 10 },
    }),
    // Fixed Rs 50,000
    line({ key: 'false-ceiling', room: 'Living', method: 'lump_sum', rate_paise: 5_000_000 }),
  ],
  // Rs 719.50 off, so the net is a round Rs 1,36,000
  document_discount: { kind: 'fixed' as const, amount_paise: 71_950 },
  round_to_rupee: false,
};
import { formatRupees } from './smc-format';

describe('quantities and lines', () => {
  it('area quantity rounds halves away from zero to two decimals', () => {
    expect(areaQuantity(12.5, 10.25)).toBe(128.13);
    expect(areaQuantity(1.15, 10)).toBe(11.5);
  });

  it('prices area, unit and lump-sum lines with discounts', () => {
    const r = priceQuotation({ ...SAMPLE, gst: INTRA });
    expect(r.lines.map((l) => l.gross_paise)).toEqual([1_921_950, 7_500_000, 5_000_000]);
    expect(r.lines[0]!.quantity).toBe(128.13);
    expect(r.lines[2]!.quantity).toBe(1);
    expect(r.gross_subtotal_paise).toBe(14_421_950);
    expect(r.line_discount_paise).toBe(750_000);
    expect(r.document_discount_paise).toBe(71_950);
    expect(r.lines.reduce((a, l) => a + l.document_discount_paise, 0)).toBe(71_950);
    expect(r.net_subtotal_paise).toBe(13_600_000);
    expect(r.issues).toEqual([]);
  });

  it('keeps room subtotals in first-seen order', () => {
    const r = priceQuotation({ ...SAMPLE, gst: INTRA });
    expect(r.rooms.map((x) => x.room)).toEqual(['Living', 'Bedroom']);
    expect(r.rooms.reduce((a, x) => a + x.net_paise, 0)).toBe(13_600_000);
    expect(r.rooms[0]!.gross_paise).toBe(6_921_950);
  });

  it('reports missing and zero quantities and caps a discount over the amount', () => {
    const r = priceQuotation({
      lines: [
        line({ key: 'a', method: 'area', length: 10, width: null, rate_paise: 100 }),
        line({ key: 'b', method: 'unit', quantity: null, rate_paise: 100 }),
        line({ key: 'c', method: 'unit', quantity: 0, rate_paise: 100 }),
        line({
          key: 'd',
          method: 'unit',
          quantity: 1,
          rate_paise: 100,
          discount: { kind: 'fixed', amount_paise: 500 },
        }),
      ],
      document_discount: null,
      gst: INTRA,
      round_to_rupee: false,
    });
    expect(r.issues.map((i) => `${i.code}:${i.line_key}`)).toEqual([
      'line_dimensions_missing:a',
      'line_quantity_missing:b',
      'line_zero_quantity:c',
      'line_discount_over_amount:d',
    ]);
    expect(r.lines[3]!.net_paise).toBe(0);
  });
});

describe('GST', () => {
  it('splits CGST and SGST when supplier and place of supply share a state', () => {
    const r = priceQuotation({ ...SAMPLE, gst: INTRA });
    expect(r.supply).toBe('intra_state');
    expect(r.cgst_paise).toBe(1_224_000);
    expect(r.sgst_paise).toBe(1_224_000);
    expect(r.igst_paise).toBe(0);
    expect(r.tax_paise).toBe(2_448_000);
    expect(r.total_paise).toBe(16_048_000);
  });

  it('charges IGST across states', () => {
    const r = priceQuotation({ ...SAMPLE, gst: INTER });
    expect(r.supply).toBe('inter_state');
    expect(r.igst_paise).toBe(2_448_000);
    expect(r.cgst_paise + r.sgst_paise).toBe(0);
    expect(r.total_paise).toBe(16_048_000);
  });

  it('keeps one tax row per rate and never assumes 18 percent', () => {
    const r = priceQuotation({
      lines: [
        line({ key: 'a', method: 'lump_sum', rate_paise: 100_000 }),
        line({
          key: 'b',
          method: 'lump_sum',
          rate_paise: 100_000,
          tax: { treatment: 'taxable', rate_percent: 5 },
        }),
        line({
          key: 'c',
          method: 'lump_sum',
          rate_paise: 100_000,
          tax: { treatment: 'exempt', rate_percent: null },
        }),
      ],
      document_discount: null,
      gst: INTRA,
      round_to_rupee: false,
    });
    expect(r.tax_rows).toEqual([
      {
        rate_percent: 5,
        taxable_paise: 100_000,
        cgst_paise: 2_500,
        sgst_paise: 2_500,
        igst_paise: null,
        tax_paise: 5_000,
      },
      {
        rate_percent: 18,
        taxable_paise: 100_000,
        cgst_paise: 9_000,
        sgst_paise: 9_000,
        igst_paise: null,
        tax_paise: 18_000,
      },
    ]);
    expect(r.exempt_paise).toBe(100_000);
    expect(r.total_paise).toBe(323_000);
  });

  it('flags a taxable line with no rate chosen and adds no tax for it', () => {
    const r = priceQuotation({
      lines: [
        line({
          key: 'a',
          method: 'lump_sum',
          rate_paise: 100_000,
          tax: { treatment: 'taxable', rate_percent: null },
        }),
      ],
      document_discount: null,
      gst: INTRA,
      round_to_rupee: false,
    });
    expect(r.issues).toEqual([{ code: 'line_tax_rate_missing', line_key: 'a' }]);
    expect(r.tax_paise).toBe(0);
    expect(r.total_paise).toBe(100_000);
  });

  it('backs tax out of tax-inclusive prices', () => {
    const r = priceQuotation({
      lines: [line({ key: 'a', method: 'lump_sum', rate_paise: 118_000 })],
      document_discount: null,
      gst: { ...INTRA, mode: 'inclusive' },
      round_to_rupee: false,
    });
    expect(r.taxable_paise).toBe(100_000);
    expect(r.cgst_paise).toBe(9_000);
    expect(r.sgst_paise).toBe(9_000);
    expect(r.total_paise).toBe(118_000);
  });

  it('rounds CGST and SGST separately on an odd amount', () => {
    const r = priceQuotation({
      lines: [line({ key: 'a', method: 'lump_sum', rate_paise: 333 })],
      document_discount: null,
      gst: INTRA,
      round_to_rupee: false,
    });
    expect([r.cgst_paise, r.sgst_paise, r.total_paise]).toEqual([30, 30, 393]);
  });

  it('charges no tax for a supplier without GST registration and flags a rate', () => {
    const r = priceQuotation({
      lines: [line({ key: 'a', method: 'lump_sum', rate_paise: 100_000 })],
      document_discount: null,
      gst: { mode: 'exclusive', supplier_state_code: null, place_of_supply_state_code: '27' },
      round_to_rupee: false,
    });
    expect(r.supply).toBe('not_registered');
    expect(r.tax_paise).toBe(0);
    expect(r.total_paise).toBe(100_000);
    expect(r.issues).toEqual([{ code: 'tax_on_unregistered_supplier', line_key: 'a' }]);
  });

  it('asks for the GST mode and the place of supply instead of guessing', () => {
    const r = priceQuotation({
      lines: [line({ key: 'a', method: 'lump_sum', rate_paise: 100 })],
      document_discount: null,
      gst: { mode: null, supplier_state_code: '27', place_of_supply_state_code: null },
      round_to_rupee: false,
    });
    expect(r.issues.map((i) => i.code)).toEqual(['gst_mode_missing', 'place_of_supply_missing']);
    expect(r.supply).toBe('unknown');
  });

  it('rounds the grand total to the rupee and shows the round-off', () => {
    const r = priceQuotation({
      lines: [
        line({
          key: 'a',
          method: 'lump_sum',
          rate_paise: 1_234_567,
          tax: { treatment: 'exempt', rate_percent: null },
        }),
      ],
      document_discount: null,
      gst: INTRA,
      round_to_rupee: true,
    });
    expect(r.total_paise).toBe(1_234_600);
    expect(r.round_off_paise).toBe(33);
  });

  it('reads the supplier state from a GSTIN', () => {
    expect(stateCodeFromGstin('27AAPFU0939F1ZV')).toBe('27');
    expect(stateCodeFromGstin('99AAPFU0939F1ZV')).toBeNull();
    expect(stateCodeFromGstin('27aapfu0939f1zv')).toBeNull();
    expect(stateCodeFromGstin(null)).toBeNull();
  });

  it('refuses a rate above 40 percent or with three decimals in the schema', () => {
    const bad = (rate: number) =>
      QuotationPricingInput.safeParse({
        lines: [
          line({
            key: 'a',
            method: 'lump_sum',
            rate_paise: 1,
            tax: { treatment: 'taxable', rate_percent: rate },
          }),
        ],
        document_discount: null,
        gst: INTRA,
        round_to_rupee: false,
      }).success;
    expect(bad(40)).toBe(true);
    expect(bad(41)).toBe(false);
    expect(bad(18.125)).toBe(false);
  });
});

describe('design-fee alternatives', () => {
  it('works out per square foot, fixed and percentage fees', () => {
    expect(feeAmountPaise({ method: 'per_sq_ft', area_sq_ft: 1_000, rate_paise: 10_000 })).toBe(
      10_000_000,
    );
    expect(feeAmountPaise({ method: 'fixed', amount_paise: 20_000_000 })).toBe(20_000_000);
    expect(
      feeAmountPaise({ method: 'percentage', percent: 10, cost_base_paise: 100_000_000 }),
    ).toBe(10_000_000);
    expect(feeAmountPaise({ method: 'percentage', percent: 7.5, cost_base_paise: 333_333 })).toBe(
      25_000,
    );
  });

  it('prices a fee option with the quotation GST context', () => {
    const r = priceFeeOption({ method: 'fixed', amount_paise: 20_000_000 }, T18, INTER, false);
    expect(r.igst_paise).toBe(3_600_000);
    expect(r.total_paise).toBe(23_600_000);
  });
});

describe('milestones', () => {
  it('gives the rounding remainder to the last stage when percentages make 100', () => {
    const r = resolveMilestones(
      [
        { basis: 'percent', percent: 33.33 },
        { basis: 'percent', percent: 33.33 },
        { basis: 'percent', percent: 33.34 },
      ],
      100_001,
    );
    expect(r.amounts_paise).toEqual([33_330, 33_330, 33_341]);
    expect(r.sum_paise).toBe(100_001);
    expect(r.issues).toEqual([]);
  });

  it('flags a schedule that does not reconcile with the payable amount', () => {
    expect(
      resolveMilestones(
        [
          { basis: 'percent', percent: 10 },
          { basis: 'percent', percent: 20 },
        ],
        1_000,
      ).issues,
    ).toEqual(['sum_under_payable']);
    expect(
      resolveMilestones(
        [
          { basis: 'percent', percent: 80 },
          { basis: 'fixed', amount_paise: 500 },
        ],
        1_000,
      ).issues,
    ).toEqual(['sum_over_payable']);
    expect(
      resolveMilestones(
        [
          { basis: 'percent', percent: 60 },
          { basis: 'percent', percent: 50 },
        ],
        1_000,
      ).issues,
    ).toEqual(['percent_over_100', 'sum_over_payable']);
  });
});

describe('numbers and words', () => {
  it('offers every state by name, in alphabetical order', () => {
    const names = GST_STATE_CHOICES.map((s) => s.label);
    expect(names).toEqual([...names].sort((x, y) => x.localeCompare(y, 'en')));
    expect(names).toHaveLength(Object.keys(GST_STATES).length);
  });

  it('uses the Indian financial year', () => {
    expect(financialYear('2026-03-31')).toBe('2025-26');
    expect(financialYear('2026-04-01')).toBe('2026-27');
    expect(financialYear('2099-12-01')).toBe('2099-00');
    expect(quotationNumber('QT', '2026-27', 7)).toBe('QT/2026-27/0007');
  });

  it('formats rupees with Indian grouping', () => {
    expect(formatInr(1_234_567_890)).toBe('Rs\u00a01,23,45,678.90');
    expect(formatInr(99_900)).toBe('Rs\u00a0999.00');
    expect(formatInr(100_000, { decimals: false })).toBe('Rs\u00a01,000');
    expect(formatInr(-5)).toBe('-Rs\u00a00.05');
  });

  // UX-09 AC-7: twenty sample renders, each written out by hand, through both money formatters.
  it.each([
    [0, 'Rs\u00a00.00', '0'],
    [100, 'Rs\u00a01.00', '1'],
    [99_900, 'Rs\u00a0999.00', '999'],
    [100_000, 'Rs\u00a01,000.00', '1,000'],
    [1_250_000, 'Rs\u00a012,500.00', '12,500'],
    [9_999_900, 'Rs\u00a099,999.00', '99,999'],
    [10_000_000, 'Rs\u00a01,00,000.00', '1,00,000'],
    [124_000_000, 'Rs\u00a012,40,000.00', '12,40,000'],
    [1_000_000_000, 'Rs\u00a01,00,00,000.00', '1,00,00,000'],
    [12_345_678_900, 'Rs\u00a012,34,56,789.00', '12,34,56,789'],
  ])('UX-09 AC-7: %i paise groups the Indian way', (paise, inr, rupees) => {
    expect(formatInr(paise)).toBe(inr);
    expect(formatRupees(paise)).toBe(`Rs\u00a0${rupees}`);
  });

  it('writes amounts in Indian words', () => {
    expect(amountInWords(12_345_678)).toBe(
      'Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Seventy Eight Paise Only',
    );
    expect(amountInWords(1_000_000_000)).toBe('Rupees One Crore Only');
    expect(amountInWords(2_500_010_000_000)).toBe(
      'Rupees Two Thousand Five Hundred Crore One Lakh Only',
    );
    expect(amountInWords(0)).toBe('Rupees Zero Only');
  });

  it('allocates so the parts always sum to the whole', () => {
    expect(allocateProportionally(10n, [1n, 1n, 1n])).toEqual([4n, 3n, 3n]);
    expect(allocateProportionally(0n, [5n, 0n])).toEqual([0n, 0n]);
  });
});
