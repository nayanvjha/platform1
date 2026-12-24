import { GstMode } from './pro-tools';
import { RUPEES_PREFIX } from './smc-format';
import { z } from './zod';

/**
 * Quotation pricing engine (Decorics parity run, unit 1, 13 Dec 2026; TATVA-DOCS/DECORICS-QUOTATION).
 *
 * Pure, deterministic arithmetic for a professional's quotation: three pricing methods, line and
 * document discounts, per-line GST with the CGST + SGST or IGST split by place of supply, design-fee
 * alternatives, milestone schedules, financial-year numbers, Indian number format and amount in words.
 *
 * Every amount is whole paise held in BigInt while it is worked on (P3: code decides, never a model).
 * Quantities, dimensions and percentages carry at most two decimals and are worked on as hundredths.
 * Halves round away from zero, as PostgreSQL `round(numeric)` does, so the database and this file agree.
 *
 * No GST rate is a default (D-DQ-R3): the professional picks one per line. The rates are configurable;
 * `GST_RATES_VALIDATED` is what this run checked (slabs after 22 Sep 2025, from secondary sources: the
 * professional's own tax adviser decides what applies to their work).
 */

// ---------------------------------------------------------------------------------------------
// Integer helpers
// ---------------------------------------------------------------------------------------------

/** round(numerator / denominator), halves away from zero; denominator > 0. */
export function divRoundBig(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new RangeError('denominator must be positive');
  if (numerator < 0n) return -divRoundBig(-numerator, denominator);
  return (numerator * 2n + denominator) / (denominator * 2n);
}

/** A number with at most two decimals as whole hundredths (1.15 -> 115n). */
export function toHundredths(n: number): bigint {
  return BigInt(Math.round(n * 100));
}

const twoDecimals = (n: number) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6;

/** Split `total` across `weights` in proportion, largest remainder first, so the parts sum exactly. */
export function allocateProportionally(total: bigint, weights: readonly bigint[]): bigint[] {
  const sum = weights.reduce((a, w) => a + w, 0n);
  if (sum === 0n || total === 0n) return weights.map(() => 0n);
  const floors = weights.map((w) => (total * w) / sum);
  const remainders = weights.map((w, i) => ({ i, r: (total * w) % sum }));
  let left = total - floors.reduce((a, f) => a + f, 0n);
  remainders.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (const { i } of remainders) {
    if (left <= 0n) break;
    floors[i] = floors[i]! + 1n;
    left -= 1n;
  }
  return floors;
}

// ---------------------------------------------------------------------------------------------
// GST states
// ---------------------------------------------------------------------------------------------

/** GST state and union territory codes (the first two digits of a GSTIN). */
export const GST_STATES: Readonly<Record<string, string>> = Object.freeze({
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
});

/** The states as a person looks for them, by name. (An object lists the keys '10' and up first.) */
export const GST_STATE_CHOICES: readonly { value: string; label: string }[] = Object.freeze(
  Object.entries(GST_STATES)
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'en')),
);

export const GstStateCode = z
  .string()
  .regex(/^[0-9]{2}$/)
  .refine((c) => c in GST_STATES, 'unknown_state_code');
export type GstStateCode = z.infer<typeof GstStateCode>;

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** The supplier's state code from a GSTIN, or null when the GSTIN is malformed or the state unknown. */
export function stateCodeFromGstin(gstin: string | null | undefined): string | null {
  if (!gstin || !GSTIN_RE.test(gstin)) return null;
  const code = gstin.slice(0, 2);
  return code in GST_STATES ? code : null;
}

// ---------------------------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------------------------

/** GST rates checked in this run; a setting may widen the list, never fill a default. */
export const GST_RATES_VALIDATED: readonly number[] = Object.freeze([0, 5, 18, 40]);

export const MAX_LINE_RATE_PAISE = 10_000_000_000;
export const MAX_QUANTITY = 1_000_000;
export const MAX_DIMENSION = 100_000;

const hundredthsNumber = (max: number) =>
  z.number().min(0).max(max).refine(twoDecimals, 'two_decimals');

export const PricingMethod = z.enum(['area', 'unit', 'lump_sum']);
export type PricingMethod = z.infer<typeof PricingMethod>;

export const PRICING_METHOD_TEXT: Readonly<Record<PricingMethod, string>> = Object.freeze({
  area: 'Length x width x rate',
  unit: 'Quantity x rate',
  lump_sum: 'Fixed amount',
});

export const Discount = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('percent'), percent: hundredthsNumber(100) }).strict(),
  z
    .object({
      kind: z.literal('fixed'),
      amount_paise: z.number().int().min(0).max(MAX_LINE_RATE_PAISE),
    })
    .strict(),
]);
export type Discount = z.infer<typeof Discount>;

export const TaxTreatment = z.enum(['taxable', 'exempt', 'non_taxable']);
export type TaxTreatment = z.infer<typeof TaxTreatment>;

export const TaxRatePercent = hundredthsNumber(40);

export const LineTax = z
  .object({
    treatment: TaxTreatment,
    /** Required for a taxable line before the quotation can be sent; null means "not chosen yet". */
    rate_percent: TaxRatePercent.nullable(),
  })
  .strict();
export type LineTax = z.infer<typeof LineTax>;

export const PricedLineInput = z
  .object({
    key: z.string().min(1).max(80),
    room: z.string().trim().min(1).max(60).nullable(),
    method: PricingMethod,
    /** unit: the quantity; area and lump_sum: ignored (derived). */
    quantity: hundredthsNumber(MAX_QUANTITY).nullable(),
    /** area only: length and width in the line's length unit (feet or metres). */
    length: hundredthsNumber(MAX_DIMENSION).nullable(),
    width: hundredthsNumber(MAX_DIMENSION).nullable(),
    /** unit and area: the rate per unit; lump_sum: the fixed amount. */
    rate_paise: z.number().int().min(0).max(MAX_LINE_RATE_PAISE),
    discount: Discount.nullable(),
    tax: LineTax,
  })
  .strict();
export type PricedLineInput = z.infer<typeof PricedLineInput>;

export const GstContext = z
  .object({
    /** Null while the professional has not chosen. */
    mode: GstMode.nullable(),
    /** The supplier's state from their GSTIN; null when the supplier is not GST-registered. */
    supplier_state_code: GstStateCode.nullable(),
    /** Where the work is supplied (for interior works, usually the site's state); null until known. */
    place_of_supply_state_code: GstStateCode.nullable(),
  })
  .strict();
export type GstContext = z.infer<typeof GstContext>;

export const QuotationPricingInput = z
  .object({
    lines: z.array(PricedLineInput).max(300),
    document_discount: Discount.nullable(),
    gst: GstContext,
    /** Round the grand total to the nearest rupee and show the round-off. */
    round_to_rupee: z.boolean(),
  })
  .strict();
export type QuotationPricingInput = z.infer<typeof QuotationPricingInput>;

export const PricingIssueCode = z.enum([
  'line_quantity_missing',
  'line_dimensions_missing',
  'line_zero_quantity',
  'line_discount_over_amount',
  'line_tax_rate_missing',
  'document_discount_over_amount',
  'gst_mode_missing',
  'place_of_supply_missing',
  'tax_on_unregistered_supplier',
]);
export type PricingIssueCode = z.infer<typeof PricingIssueCode>;

export interface PricingIssue {
  code: PricingIssueCode;
  /** The line key, or null for the whole quotation. */
  line_key: string | null;
}

export type SupplyKind = 'intra_state' | 'inter_state' | 'unknown' | 'not_registered';

export interface PricedLine {
  key: string;
  room: string | null;
  method: PricingMethod;
  /** Hundredths-exact quantity used (area = length x width, lump_sum = 1). */
  quantity: number;
  gross_paise: number;
  line_discount_paise: number;
  /** This line's share of the document discount. */
  document_discount_paise: number;
  /** gross - both discounts: the amount the line contributes, as entered (tax-inclusive in inclusive mode). */
  net_paise: number;
  treatment: TaxTreatment;
  tax_rate_percent: number | null;
}

export interface RoomTotal {
  room: string | null;
  gross_paise: number;
  discount_paise: number;
  net_paise: number;
}

export interface TaxRow {
  rate_percent: number;
  taxable_paise: number;
  /** Null when the split cannot be told (place of supply unknown). */
  cgst_paise: number | null;
  sgst_paise: number | null;
  igst_paise: number | null;
  tax_paise: number;
}

export interface QuotationPricing {
  lines: PricedLine[];
  rooms: RoomTotal[];
  gross_subtotal_paise: number;
  line_discount_paise: number;
  document_discount_paise: number;
  /** Sum of line nets (after both discounts). */
  net_subtotal_paise: number;
  supply: SupplyKind;
  tax_rows: TaxRow[];
  exempt_paise: number;
  non_taxable_paise: number;
  taxable_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  tax_paise: number;
  round_off_paise: number;
  total_paise: number;
  issues: PricingIssue[];
}

// ---------------------------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------------------------

/** length x width to two decimals (hundredths), halves away from zero. */
export function areaQuantity(length: number, width: number): number {
  const h = divRoundBig(toHundredths(length) * toHundredths(width), 100n);
  return Number(h) / 100;
}

/** The quantity a line prices at, or null when it is not entered yet. */
export function lineQuantity(
  line: Pick<PricedLineInput, 'method' | 'quantity' | 'length' | 'width'>,
): number | null {
  if (line.method === 'lump_sum') return 1;
  if (line.method === 'area') {
    if (line.length === null || line.width === null) return null;
    return areaQuantity(line.length, line.width);
  }
  return line.quantity;
}

/** round(quantity x rate) in paise. */
export function grossPaise(quantity: number, ratePaise: number): bigint {
  return divRoundBig(toHundredths(quantity) * BigInt(ratePaise), 100n);
}

/** A discount on `base`, never more than `base`; `over` is true when it had to be capped. */
export function discountOn(base: bigint, d: Discount | null): { paise: bigint; over: boolean } {
  if (!d) return { paise: 0n, over: false };
  const want =
    d.kind === 'percent'
      ? divRoundBig(base * toHundredths(d.percent), 10_000n)
      : BigInt(d.amount_paise);
  return want > base ? { paise: base, over: true } : { paise: want, over: false };
}

// ---------------------------------------------------------------------------------------------
// The whole quotation
// ---------------------------------------------------------------------------------------------

export function supplyKind(gst: GstContext): SupplyKind {
  if (gst.supplier_state_code === null) return 'not_registered';
  if (gst.place_of_supply_state_code === null) return 'unknown';
  return gst.supplier_state_code === gst.place_of_supply_state_code ? 'intra_state' : 'inter_state';
}

/**
 * Prices a quotation. Discounts reduce the taxable value (they are agreed before supply). The document
 * discount is spread across lines in proportion to their net, so GST is worked out on what is charged.
 * GST is worked out per rate (one row per rate, as a tax summary prints), CGST and SGST each at half the
 * rate and rounded separately.
 */
export function priceQuotation(input: QuotationPricingInput): QuotationPricing {
  const issues: PricingIssue[] = [];
  const supply = supplyKind(input.gst);

  const staged = input.lines.map((line) => {
    const q = lineQuantity(line);
    if (q === null) {
      issues.push({
        code: line.method === 'area' ? 'line_dimensions_missing' : 'line_quantity_missing',
        line_key: line.key,
      });
    } else if (q === 0) {
      issues.push({ code: 'line_zero_quantity', line_key: line.key });
    }
    const quantity = q ?? 0;
    const gross = grossPaise(quantity, line.rate_paise);
    const disc = discountOn(gross, line.discount);
    if (disc.over) issues.push({ code: 'line_discount_over_amount', line_key: line.key });
    if (
      line.tax.treatment === 'taxable' &&
      line.tax.rate_percent === null &&
      supply !== 'not_registered'
    ) {
      issues.push({ code: 'line_tax_rate_missing', line_key: line.key });
    }
    if (
      supply === 'not_registered' &&
      line.tax.treatment === 'taxable' &&
      (line.tax.rate_percent ?? 0) > 0
    ) {
      issues.push({ code: 'tax_on_unregistered_supplier', line_key: line.key });
    }
    return { line, quantity, gross, lineDiscount: disc.paise, afterLine: gross - disc.paise };
  });

  const afterLineTotal = staged.reduce((a, s) => a + s.afterLine, 0n);
  const docDisc = discountOn(afterLineTotal, input.document_discount);
  if (docDisc.over) issues.push({ code: 'document_discount_over_amount', line_key: null });
  const docShares = allocateProportionally(
    docDisc.paise,
    staged.map((s) => s.afterLine),
  );

  const lines: PricedLine[] = staged.map((s, i) => ({
    key: s.line.key,
    room: s.line.room,
    method: s.line.method,
    quantity: s.quantity,
    gross_paise: Number(s.gross),
    line_discount_paise: Number(s.lineDiscount),
    document_discount_paise: Number(docShares[i]!),
    net_paise: Number(s.afterLine - docShares[i]!),
    treatment: s.line.tax.treatment,
    tax_rate_percent: s.line.tax.treatment === 'taxable' ? s.line.tax.rate_percent : null,
  }));

  // Rooms keep first-seen order.
  const roomMap = new Map<string, RoomTotal>();
  for (const l of lines) {
    const k = l.room ?? '\u0000';
    const r = roomMap.get(k) ?? { room: l.room, gross_paise: 0, discount_paise: 0, net_paise: 0 };
    r.gross_paise += l.gross_paise;
    r.discount_paise += l.line_discount_paise + l.document_discount_paise;
    r.net_paise += l.net_paise;
    roomMap.set(k, r);
  }

  const net = lines.reduce((a, l) => a + BigInt(l.net_paise), 0n);
  let exempt = 0n;
  let nonTaxable = 0n;
  const byRate = new Map<number, bigint>();
  const chargeTax = supply !== 'not_registered' && input.gst.mode !== null;
  if (supply !== 'not_registered' && input.gst.mode === null && lines.length > 0) {
    issues.push({ code: 'gst_mode_missing', line_key: null });
  }
  if (supply === 'unknown') issues.push({ code: 'place_of_supply_missing', line_key: null });

  for (const l of lines) {
    const amount = BigInt(l.net_paise);
    if (l.treatment === 'exempt') exempt += amount;
    else if (l.treatment === 'non_taxable') nonTaxable += amount;
    else if (chargeTax && l.tax_rate_percent !== null) {
      byRate.set(l.tax_rate_percent, (byRate.get(l.tax_rate_percent) ?? 0n) + amount);
    }
    // A taxable line with no rate yet adds no tax; it is reported as line_tax_rate_missing.
  }

  const taxRows: TaxRow[] = [];
  let cgst = 0n;
  let sgst = 0n;
  let igst = 0n;
  let taxTotal = 0n;
  let taxable = 0n;
  for (const rate of [...byRate.keys()].sort((a, b) => a - b)) {
    const amount = byRate.get(rate)!;
    const rH = toHundredths(rate);
    let base: bigint;
    let c: bigint | null = null;
    let s: bigint | null = null;
    let g: bigint | null = null;
    let tax: bigint;
    if (input.gst.mode === 'exclusive') {
      base = amount;
      if (supply === 'intra_state') {
        c = divRoundBig(base * rH, 20_000n);
        s = c;
        tax = c + s;
      } else if (supply === 'inter_state') {
        g = divRoundBig(base * rH, 10_000n);
        tax = g;
      } else {
        tax = divRoundBig(base * rH, 10_000n);
      }
    } else {
      // Inclusive: the amount already holds the tax.
      base = divRoundBig(amount * 10_000n, 10_000n + rH);
      tax = amount - base;
      if (supply === 'intra_state') {
        c = divRoundBig(tax, 2n);
        s = tax - c;
      } else if (supply === 'inter_state') {
        g = tax;
      }
    }
    taxable += base;
    taxTotal += tax;
    cgst += c ?? 0n;
    sgst += s ?? 0n;
    igst += g ?? 0n;
    taxRows.push({
      rate_percent: rate,
      taxable_paise: Number(base),
      cgst_paise: c === null ? null : Number(c),
      sgst_paise: s === null ? null : Number(s),
      igst_paise: g === null ? null : Number(g),
      tax_paise: Number(tax),
    });
  }

  const beforeRound = input.gst.mode === 'exclusive' && chargeTax ? net + taxTotal : net;
  let roundOff = 0n;
  let total = beforeRound;
  if (input.round_to_rupee) {
    total = divRoundBig(beforeRound, 100n) * 100n;
    roundOff = total - beforeRound;
  }

  return {
    lines,
    rooms: [...roomMap.values()],
    gross_subtotal_paise: Number(staged.reduce((a, s) => a + s.gross, 0n)),
    line_discount_paise: Number(staged.reduce((a, s) => a + s.lineDiscount, 0n)),
    document_discount_paise: Number(docDisc.paise),
    net_subtotal_paise: Number(net),
    supply,
    tax_rows: taxRows,
    exempt_paise: Number(exempt),
    non_taxable_paise: Number(nonTaxable),
    taxable_paise: Number(taxable),
    cgst_paise: Number(cgst),
    sgst_paise: Number(sgst),
    igst_paise: Number(igst),
    tax_paise: Number(taxTotal),
    round_off_paise: Number(roundOff),
    total_paise: Number(total),
    issues,
  };
}

// ---------------------------------------------------------------------------------------------
// Design-fee alternatives
// ---------------------------------------------------------------------------------------------

export const FeeMethod = z.enum(['per_sq_ft', 'fixed', 'percentage']);
export type FeeMethod = z.infer<typeof FeeMethod>;

export const FeeBasis = z.discriminatedUnion('method', [
  z
    .object({
      method: z.literal('per_sq_ft'),
      area_sq_ft: hundredthsNumber(MAX_QUANTITY),
      rate_paise: z.number().int().min(0).max(MAX_LINE_RATE_PAISE),
    })
    .strict(),
  z
    .object({
      method: z.literal('fixed'),
      amount_paise: z.number().int().min(0).max(MAX_LINE_RATE_PAISE),
    })
    .strict(),
  z
    .object({
      method: z.literal('percentage'),
      percent: hundredthsNumber(100),
      /** The project cost the percentage applies to, stated on the quotation. */
      cost_base_paise: z
        .number()
        .int()
        .min(0)
        .max(MAX_LINE_RATE_PAISE * 10),
    })
    .strict(),
]);
export type FeeBasis = z.infer<typeof FeeBasis>;

/** The fee before tax for one alternative. */
export function feeAmountPaise(basis: FeeBasis): number {
  switch (basis.method) {
    case 'per_sq_ft':
      return Number(grossPaise(basis.area_sq_ft, basis.rate_paise));
    case 'fixed':
      return basis.amount_paise;
    case 'percentage':
      return Number(
        divRoundBig(BigInt(basis.cost_base_paise) * toHundredths(basis.percent), 10_000n),
      );
  }
}

/** One fee alternative priced with the quotation's GST context (fees are a service; one taxable line). */
export function priceFeeOption(
  basis: FeeBasis,
  tax: LineTax,
  gst: GstContext,
  roundToRupee: boolean,
) {
  return priceQuotation({
    lines: [
      {
        key: 'fee',
        room: null,
        method: 'lump_sum',
        quantity: null,
        length: null,
        width: null,
        rate_paise: feeAmountPaise(basis),
        discount: null,
        tax,
      },
    ],
    document_discount: null,
    gst,
    round_to_rupee: roundToRupee,
  });
}

// ---------------------------------------------------------------------------------------------
// Payment milestones
// ---------------------------------------------------------------------------------------------

export const MilestoneBasis = z.discriminatedUnion('basis', [
  z.object({ basis: z.literal('percent'), percent: hundredthsNumber(100) }).strict(),
  z
    .object({
      basis: z.literal('fixed'),
      amount_paise: z
        .number()
        .int()
        .min(0)
        .max(MAX_LINE_RATE_PAISE * 10),
    })
    .strict(),
]);
export type MilestoneBasis = z.infer<typeof MilestoneBasis>;

export type MilestoneScheduleIssue = 'percent_over_100' | 'sum_over_payable' | 'sum_under_payable';

/**
 * Turns a schedule into paise. Percentages are of `payablePaise`. When the percentages reach exactly 100
 * and there are no fixed stages, the last percentage stage takes the rounding remainder so the schedule
 * sums to the payable amount exactly.
 */
export function resolveMilestones(
  schedule: readonly MilestoneBasis[],
  payablePaise: number,
): { amounts_paise: number[]; sum_paise: number; issues: MilestoneScheduleIssue[] } {
  const payable = BigInt(payablePaise);
  const amounts = schedule.map((m) =>
    m.basis === 'fixed'
      ? BigInt(m.amount_paise)
      : divRoundBig(payable * toHundredths(m.percent), 10_000n),
  );
  const pctH = schedule.reduce(
    (a, m) => a + (m.basis === 'percent' ? toHundredths(m.percent) : 0n),
    0n,
  );
  const issues: MilestoneScheduleIssue[] = [];
  if (pctH > 10_000n) issues.push('percent_over_100');
  const allPercent = schedule.length > 0 && schedule.every((m) => m.basis === 'percent');
  if (allPercent && pctH === 10_000n) {
    const last = amounts.length - 1;
    const others = amounts.slice(0, last).reduce((a, x) => a + x, 0n);
    amounts[last] = payable - others;
  }
  const sum = amounts.reduce((a, x) => a + x, 0n);
  if (sum > payable) issues.push('sum_over_payable');
  else if (sum < payable) issues.push('sum_under_payable');
  return { amounts_paise: amounts.map(Number), sum_paise: Number(sum), issues };
}

// ---------------------------------------------------------------------------------------------
// Numbering, money format and words
// ---------------------------------------------------------------------------------------------

/** Indian financial year (1 April to 31 March) of a `YYYY-MM-DD` date, as `2026-27`. */
export function financialYear(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(isoDate);
  if (!m) throw new RangeError('expected YYYY-MM-DD');
  const y = Number(m[1]);
  const start = Number(m[2]) >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export const QuotationNumberPrefix = z.string().regex(/^[A-Z0-9][A-Z0-9-]{0,9}$/);

/** `QT/2026-27/0007`: the prefix, the financial year and a sequence that restarts each year. */
export function quotationNumber(prefix: string, fy: string, seq: number): string {
  if (!Number.isInteger(seq) || seq < 1 || seq > 999_999)
    throw new RangeError('sequence out of range');
  return `${prefix}/${fy}/${String(seq).padStart(4, '0')}`;
}

/** Indian digit grouping: 12345678 -> "1,23,45,678". */
export function groupIndian(whole: bigint): string {
  const s = whole.toString();
  if (s.length <= 3) return s;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

/**
 * Rupees from paise in Indian format: 1234567890 -> "Rs 1,23,45,678.90", after `RUPEES_PREFIX`
 * (R-07-money, `smc-format.ts`).
 */
export function formatInr(
  paise: number,
  opts: { symbol?: boolean; decimals?: boolean } = {},
): string {
  const { symbol = true, decimals = true } = opts;
  const p = BigInt(paise);
  const neg = p < 0n;
  const abs = neg ? -p : p;
  const body = decimals
    ? `${groupIndian(abs / 100n)}.${String(abs % 100n).padStart(2, '0')}`
    : groupIndian(divRoundBig(abs, 100n));
  return `${neg ? '-' : ''}${symbol ? RUPEES_PREFIX : ''}${body}`;
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function below100(n: number): string {
  if (n < 20) return ONES[n]!;
  return [TENS[Math.floor(n / 10)]!, ONES[n % 10]!].filter(Boolean).join(' ');
}

function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : '', r ? below100(r) : ''].filter(Boolean).join(' ');
}

/** Whole number in Indian words (crore, lakh, thousand). */
export function numberInIndianWords(whole: bigint): string {
  if (whole === 0n) return 'Zero';
  const parts: string[] = [];
  const crore = whole / 10_000_000n;
  let rest = Number(whole % 10_000_000n);
  if (crore > 0n) parts.push(`${numberInIndianWords(crore)} Crore`);
  const lakh = Math.floor(rest / 100_000);
  rest %= 100_000;
  const thousand = Math.floor(rest / 1_000);
  rest %= 1_000;
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (rest) parts.push(below1000(rest));
  return parts.join(' ');
}

/** "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Seventy Eight Paise Only". */
export function amountInWords(paise: number): string {
  const p = BigInt(paise);
  if (p < 0n) throw new RangeError('amount must not be negative');
  const rupees = p / 100n;
  const ps = Number(p % 100n);
  const r = `Rupees ${numberInIndianWords(rupees)}`;
  return ps ? `${r} and ${below100(ps)} Paise Only` : `${r} Only`;
}
