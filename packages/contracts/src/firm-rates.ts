import { QuotationUnit } from './pro-tools';
import { MAX_LINE_RATE_PAISE, TaxRatePercent, TaxTreatment } from './quotation-engine';
import { z } from './zod';

/**
 * A firm's own rate file, checked row by row before any of it is used. Behind
 * `lab_firm_rates` (404 while off). The file is read on the server each time it is checked or
 * confirmed and is never stored. No model reads it.
 *
 * A row is `ready` only when its name, unit, rate and tax are certain. Anything less is a question
 * (`choice`) or left out with its reason (`refused`); nothing is guessed and nothing goes in or
 * stays out without being shown.
 */
export const RATE_FILE_MAX_BYTES = 1_048_576;
export const RATE_FILE_MAX_ROWS = 2_000;
export const RATE_FILE_MAX_COLUMNS = 40;

const line = z.number().int().min(1).max(1_048_576);
const column = z
  .number()
  .int()
  .min(0)
  .max(RATE_FILE_MAX_COLUMNS - 1);
const ratePaise = z.number().int().min(1).max(MAX_LINE_RATE_PAISE);
const day = z.iso.date();

export const RateFileColumn = z.enum([
  'name',
  'category',
  'spec',
  'unit',
  'rate',
  'gst',
  'gst_included',
]);
export type RateFileColumn = z.infer<typeof RateFileColumn>;
export const RATE_FILE_COLUMN_TEXT: Readonly<Record<RateFileColumn, string>> = Object.freeze({
  name: 'Item',
  category: 'Group',
  spec: 'Material or details',
  unit: 'Unit',
  rate: 'Rate in rupees',
  gst: 'GST',
  gst_included: 'Whether GST is in the rate',
});

/** Which column holds what, by its place from the left, counted from 0. */
export const RateFileColumns = z.partialRecord(RateFileColumn, column);
export type RateFileColumns = z.infer<typeof RateFileColumns>;

/** What the person said of every row that does not say it itself. Null: not said. */
export const RateFileDefaults = z
  .object({
    unit: QuotationUnit.nullable(),
    gst_percent: TaxRatePercent.nullable(),
    gst_included: z.boolean().nullable(),
    /** The person looked at a rate heading Tatva does not fully know: it is rupees for one unit. */
    rupees_each: z.boolean().optional(),
  })
  .strict();
export type RateFileDefaults = z.infer<typeof RateFileDefaults>;

/** Answered by saying "yes, use it": the value is read, but there is a reason to look first. */
export const RateRowQuestion = z.enum([
  'formula',
  'hidden',
  'struck_out',
  /** Someone wrote a comment on a cell of the row. */
  'comment',
  'total_row',
  'gst_unusual',
  'big_change',
]);
export type RateRowQuestion = z.infer<typeof RateRowQuestion>;

/** Answered with a value, for the row or for the whole file. */
export const RateRowGap = z.enum([
  'name_missing',
  'name_merged',
  'name_formula',
  'name_long',
  'name_contact',
  'name_unclear',
  'unit_missing',
  'unit_unknown',
  'unit_differs',
  'rate_unclear',
  'rate_heading',
  'rate_shown',
  'gst_missing',
  'gst_unclear',
  'gst_included_missing',
  'gst_included_unclear',
  'same_item',
]);
export type RateRowGap = z.infer<typeof RateRowGap>;

/** Left out, unless the person types the rate. */
export const RateRowRefusal = z.enum([
  'rate_missing',
  'rate_text',
  'rate_range',
  'rate_zero',
  'rate_negative',
  'rate_too_large',
  'rate_currency',
  'rate_date',
  'rate_error',
  'same_row',
]);
export type RateRowRefusal = z.infer<typeof RateRowRefusal>;
export const RateRowIssueCode = z.enum([
  ...RateRowQuestion.options,
  ...RateRowGap.options,
  ...RateRowRefusal.options,
]);
export type RateRowIssueCode = z.infer<typeof RateRowIssueCode>;

export const RateRowIssue = z
  .object({
    code: RateRowIssueCode,
    text: z.string().max(300),
    /** The other row it is about, for a repeated item. */
    other_row: line.nullable(),
  })
  .strict();
export type RateRowIssue = z.infer<typeof RateRowIssue>;

export const RateRowState = z.enum(['ready', 'choice', 'refused', 'left_out']);
export type RateRowState = z.infer<typeof RateRowState>;

/** What the person said about one row. A typed value takes the place of the cell. */
export const RateRowDecision = z
  .object({
    row: line,
    leave_out: z.literal(true).optional(),
    use: z.array(RateRowQuestion).max(6).optional(),
    name: z.string().trim().min(1).max(120).optional(),
    unit: QuotationUnit.optional(),
    rate_paise: ratePaise.optional(),
    gst_percent: TaxRatePercent.optional(),
    gst_included: z.boolean().optional(),
  })
  .strict();
export type RateRowDecision = z.infer<typeof RateRowDecision>;

/** One rate as it is kept. `rate_paise` is before GST; `stated_paise` is what the file says. */
const kept = {
  name: z.string().min(1).max(120),
  category: z.string().max(60),
  spec: z.string().max(500),
  unit: QuotationUnit,
  stated_paise: ratePaise,
  gst_included: z.boolean(),
  rate_paise: ratePaise,
  tax_treatment: TaxTreatment,
  tax_rate_percent: TaxRatePercent.nullable(),
};

export const RateFileRow = z
  .object({
    row: line,
    state: RateRowState,
    /** What the cells say, as written, for the person to compare. */
    written: z
      .object({
        name: z.string().max(200),
        unit: z.string().max(200),
        rate: z.string().max(200),
        gst: z.string().max(200),
      })
      .strict(),
    name: z.string().max(200),
    category: z.string().max(60),
    spec: z.string().max(500),
    unit: QuotationUnit.nullable(),
    stated_paise: ratePaise.nullable(),
    gst_included: z.boolean().nullable(),
    /** Before GST. Null until everything it needs is known. */
    rate_paise: ratePaise.nullable(),
    tax_treatment: TaxTreatment,
    tax_rate_percent: TaxRatePercent.nullable(),
    issues: z.array(RateRowIssue).max(12),
    /** The same item in the version used now, before GST. */
    was_paise: ratePaise.nullable(),
  })
  .strict();
export type RateFileRow = z.infer<typeof RateFileRow>;

export const RateFileCounts = z
  .object({
    ready: z.number().int().min(0),
    choice: z.number().int().min(0),
    refused: z.number().int().min(0),
    left_out: z.number().int().min(0),
  })
  .strict();
export type RateFileCounts = z.infer<typeof RateFileCounts>;

export const RateFileCheck = z
  .object({
    file_name: z.string().max(200),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    sheets: z
      .array(z.object({ name: z.string().max(100), hidden: z.boolean() }).strict())
      .min(1)
      .max(50),
    sheet: z.number().int().min(0),
    /** The row with the column names, or null when none was found. */
    header_row: line.nullable(),
    headings: z
      .array(
        z
          .object({
            column,
            text: z.string().max(200),
            example: z.string().max(200),
            hidden: z.boolean(),
          })
          .strict(),
      )
      .max(RATE_FILE_MAX_COLUMNS),
    columns: RateFileColumns,
    /** Columns that could be the rate. More than one: the person says which. */
    rate_columns: z.array(column).max(RATE_FILE_MAX_COLUMNS),
    defaults: RateFileDefaults,
    /** What the headings say of the whole file, to be confirmed: "Rate per sq ft incl. GST". */
    heading_says: RateFileDefaults,
    /** Lines of the file that are no rate and may change the rates, as they are written. */
    notes: z.array(z.object({ row: line, text: z.string().max(300) }).strict()).max(50),
    /** How many such lines there are, when that is more than are listed. */
    note_count: z.number().int().min(0),
    rows: z.array(RateFileRow).max(RATE_FILE_MAX_ROWS),
    blank_rows: z.number().int().min(0),
    counts: RateFileCounts,
    /** The version made from this very file, when there is one. */
    same_file_version: z.number().int().min(1).nullable(),
    /** The newest version there is, to be sent back with the yes. */
    latest_version: z.number().int().min(1).nullable(),
  })
  .strict();
export type RateFileCheck = z.infer<typeof RateFileCheck>;

const file = {
  file_name: z.string().trim().min(1).max(200),
  file_base64: z.base64().max(Math.ceil(RATE_FILE_MAX_BYTES / 3) * 4),
  sheet: z.number().int().min(0).max(49).optional(),
  header_row: line.nullable().optional(),
  columns: RateFileColumns.optional(),
  defaults: RateFileDefaults.optional(),
  decisions: z.array(RateRowDecision).max(RATE_FILE_MAX_ROWS).optional(),
};
export const RateFileCheckBody = z.object(file).strict();
export type RateFileCheckBody = z.infer<typeof RateFileCheckBody>;

const named = {
  name: z.string().trim().min(1).max(80),
  city: z.string().trim().min(1).max(60).nullable(),
  starts_on: day,
  /** The last day these rates may be used. */
  ends_on: day,
};
/** The same file with the answers again, and the numbers the person saw when they said yes. */
export const FirmRateBookCreate = z
  .object({
    ...file,
    columns: RateFileColumns,
    defaults: RateFileDefaults,
    ...named,
    expect: z
      .object({
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
        latest_version: z.number().int().min(1).nullable(),
        ready: z.number().int().min(1),
        out: z.number().int().min(0),
      })
      .strict(),
  })
  .strict()
  .refine((b) => b.starts_on <= b.ends_on, { error: 'ends_before_start', path: ['ends_on'] });
export type FirmRateBookCreate = z.infer<typeof FirmRateBookCreate>;

export const FirmRateBookState = z.enum([
  'in_use',
  'not_started',
  'ended',
  'replaced',
  'withdrawn',
]);
export type FirmRateBookState = z.infer<typeof FirmRateBookState>;
export const FIRM_RATE_BOOK_STATE_TEXT: Readonly<Record<FirmRateBookState, string>> = Object.freeze(
  {
    in_use: 'Used for new quotes',
    not_started: 'Not started yet',
    ended: 'Ended. New quotes say "Rate needed"',
    replaced: 'Replaced by a newer version',
    withdrawn: 'Withdrawn',
  },
);

export const FirmRateBookSummary = z
  .object({
    version: z.number().int().min(1),
    ...named,
    state: FirmRateBookState,
    file_name: z.string(),
    rates: z.number().int(),
    left_out: z.number().int(),
    made_by: z.string().nullable(),
    made_at: z.iso.datetime({ offset: true }),
  })
  .strict();
export type FirmRateBookSummary = z.infer<typeof FirmRateBookSummary>;
export const FirmRateBookList = z.object({ data: z.array(FirmRateBookSummary) }).strict();
export type FirmRateBookList = z.infer<typeof FirmRateBookList>;

export const FirmRateRow = z.object({ id: z.uuid(), row: line, ...kept }).strict();
export type FirmRateRow = z.infer<typeof FirmRateRow>;
export const FirmRateBook = FirmRateBookSummary.extend({ rows: z.array(FirmRateRow) }).strict();
export type FirmRateBook = z.infer<typeof FirmRateBook>;

export const FirmRateExport = z.object({ file_name: z.string(), csv: z.string() }).strict();
export type FirmRateExport = z.infer<typeof FirmRateExport>;

/** Where the rates of one quote come from. Shown to the firm, never to its client. */
export const FirmQuoteRates = z
  .object({
    books: z.array(
      z
        .object({
          version: z.number().int().min(1),
          name: z.string(),
          ends_on: day,
          ended: z.boolean(),
          withdrawn: z.boolean(),
          /** Lines at the rate as it stands in that version. A rate typed over since is `typed`. */
          lines: z.number().int().min(1),
        })
        .strict(),
    ),
    /** The version a new quote would use today, when there is one. */
    in_use: z.number().int().min(1).nullable(),
    /** Lines with a rate that came from no rate file. */
    typed: z.number().int().min(0),
    needed: z.number().int().min(0),
  })
  .strict();
export type FirmQuoteRates = z.infer<typeof FirmQuoteRates>;

/** The draft's lines that came from a rate file, at the version used now, because a person asked. */
export const FirmRepriced = z
  .object({
    version: z.number().int().min(1),
    book_version: z.number().int().min(1),
    changed: z.array(
      z
        .object({ label: z.string(), was_paise: z.number().int(), now_paise: z.number().int() })
        .strict(),
    ),
    same: z.number().int().min(0),
    /** Not in the version used now. They keep the rate they had. */
    kept: z.array(z.string()),
  })
  .strict();
export type FirmRepriced = z.infer<typeof FirmRepriced>;
