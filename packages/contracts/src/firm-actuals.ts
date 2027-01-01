import { Money } from './quotation-studio';
import { z } from './zod';

/**
 * A named person checks a quote before a client gets it, and a finished job is put beside
 * what was quoted. What a job cost is the firm's own and is on nothing a client sees.
 */
const uuid = z.uuid();
const at = z.iso.datetime({ offset: true });

export const QuoteFaultReason = z.enum(['size', 'quantity', 'rate', 'missed', 'extra', 'words']);
export type QuoteFaultReason = z.infer<typeof QuoteFaultReason>;
/** A line that is wrong; null when something is missing that should have a line. */
export const QuoteFault = z.object({ line_id: uuid.nullable(), reason: QuoteFaultReason }).strict();
export type QuoteFault = z.infer<typeof QuoteFault>;
export const QuoteCheckCreate = z
  .object({
    /** The total the person read, so another version is never signed by mistake. */
    total_paise: z.number().int().min(0),
    faults: z.array(QuoteFault).max(200),
  })
  .strict();
export type QuoteCheckCreate = z.infer<typeof QuoteCheckCreate>;
export const QuoteCheck = z
  .object({
    checked_by: z.string().nullable(),
    checked_at: at,
    right: z.boolean(),
    faults: z.array(QuoteFault),
  })
  .strict();
export type QuoteCheck = z.infer<typeof QuoteCheck>;
/** Newest first. A client can get the version while the first one says it is right. */
export const QuoteCheckList = z
  .object({ may_send: z.boolean(), data: z.array(QuoteCheck) })
  .strict();
export type QuoteCheckList = z.infer<typeof QuoteCheckList>;

export const ActualSource = z.enum([
  'supplier_bill',
  'contractor_bill',
  'wage_record',
  'stock_record',
  'other_record',
]);
export type ActualSource = z.infer<typeof ActualSource>;
export const ActualReason = z.enum([
  'design_change',
  'missed_item',
  'rate',
  'site_condition',
  'measurement',
  'unknown',
]);
export type ActualReason = z.infer<typeof ActualReason>;

export const FirmActualCreate = z
  .object({
    id: uuid,
    /** A line of the agreed quote, or null with a name for something the quote did not have. */
    line_id: uuid.nullable(),
    label: z.string().trim().min(1).max(120).nullable(),
    quantity: z.number().min(0).max(999_999_999).multipleOf(0.001).nullable(),
    amount_paise: z.number().int().min(0).max(100_000_000_000),
    source: ActualSource,
    /** Which paper, for example the number of the bill. */
    source_ref: z.string().trim().min(1).max(60),
    dated_on: z.iso.date(),
    reason: ActualReason.nullable(),
    replaces: uuid.nullable(),
  })
  .strict()
  .refine((a) => (a.line_id === null) === (a.label !== null), { path: ['label'] });
export type FirmActualCreate = z.infer<typeof FirmActualCreate>;

export const FirmActual = z
  .object({
    id: uuid,
    label: z.string().nullable(),
    quantity: z.number().nullable(),
    amount: Money,
    source: ActualSource,
    source_ref: z.string(),
    dated_on: z.iso.date(),
    reason: ActualReason.nullable(),
    recorded_by: z.string().nullable(),
    recorded_at: at,
    /** How many times it was corrected; every earlier row is kept. */
    corrections: z.number().int().min(0),
  })
  .strict();
export type FirmActual = z.infer<typeof FirmActual>;

export const ActualRow = z
  .object({
    line_id: uuid,
    room: z.string().nullable(),
    label: z.string(),
    unit: z.string(),
    quoted_quantity: z.number(),
    quoted: Money,
    actual: FirmActual.nullable(),
    /** What is left of the quoted amount after the cost; below zero, it cost more than was quoted. */
    left: Money.nullable(),
    needs_reason: z.boolean(),
  })
  .strict();
export type ActualRow = z.infer<typeof ActualRow>;

/** The agreed version that is meant; without it, the one agreed to last. */
export const FirmActualsQuery = z
  .object({ version: z.coerce.number().int().min(1).optional() })
  .strict();
export type FirmActualsQuery = z.infer<typeof FirmActualsQuery>;

export const FirmActuals = z
  .object({
    version: z.number().int().min(1),
    /** Every version that is agreed now: one for each room, or one for the whole job (no title). */
    agreed: z.array(
      z.object({ version: z.number().int().min(1), room: z.string().nullable() }).strict(),
    ),
    quote_number: z.string().nullable(),
    /** Whether the quoted amounts hold GST; the costs are to be typed the same way. */
    gst_included: z.boolean(),
    rows: z.array(ActualRow),
    /** What the quote did not have. */
    extras: z.array(FirmActual),
    totals: z
      .object({
        /** Taken off the whole quote; the amounts of the lines are before it. */
        discount: Money,
        quoted: Money,
        actual: Money,
        left: Money,
        lines_without_cost: z.number().int(),
        without_reason: z.number().int(),
      })
      .strict(),
    /** `final` only for a job that is done, with a cost on every line; else why it is not. */
    state: z.enum(['final', 'job_open', 'incomplete']),
  })
  .strict();
export type FirmActuals = z.infer<typeof FirmActuals>;

/** Quantities closer than this are the same: the "close enough" of the test workbook. */
export const ACTUAL_CLOSE = 0.02;

/** A line needs a reason when it cost more than was quoted, or used another quantity. */
export function actualNeedsReason(
  quoted: { quantity: number; paise: number },
  actual: { quantity: number | null; paise: number },
): boolean {
  if (actual.paise > quoted.paise) return true;
  if (actual.quantity === null) return false;
  return (
    Math.abs(actual.quantity - quoted.quantity) >
    ACTUAL_CLOSE * Math.max(actual.quantity, quoted.quantity)
  );
}

export const ACTUAL_WORDS = Object.freeze({
  title: 'Quoted and actual cost',
  open: 'Compare the quote with what it cost',
  checkedBy: (name: string | null, day: string) =>
    `Checked by a person: ${name ?? 'someone who has left'}, ${day}`,
  fault: {
    size: 'A size is wrong',
    quantity: 'The quantity is wrong',
    rate: 'The rate is wrong',
    missed: 'Something is missing',
    extra: 'It does not belong here',
    words: 'The words are wrong',
  } satisfies Record<QuoteFaultReason, string>,
  source: {
    supplier_bill: "Supplier's bill",
    contractor_bill: "Contractor's bill",
    wage_record: 'Wage record',
    stock_record: 'Stock record',
    other_record: 'Another paper',
  } satisfies Record<ActualSource, string>,
  reason: {
    design_change: 'The design changed',
    missed_item: 'Something was missed in the quote',
    rate: 'The rate was different',
    site_condition: 'Something on the site',
    measurement: 'The measuring was off',
    unknown: 'Not known',
  } satisfies Record<ActualReason, string>,
});
