import { BOQ_CATEGORY_LABEL, type BoqCategory } from './plan-boq';
import { quoteChanges, QUOTE_WORDS, unitWords } from './quote-words';
import { type QuoteScope, ScopeCategory, ScopeState } from './quote-scope';
import { formatInr } from './quotation-engine';
import { EstimateExport, Money, QuoteDocument } from './quotation-studio';
import { z } from './zod';

/**
 * What a firm hands to its client, or keeps for itself, for one version of a quote. The
 * server builds this once; the preview, the PDF and the Excel file only draw it and work out no
 * figure. What a client must not see is in `internal` alone, so a client copy cannot carry it.
 */
export const FirmFileCopy = z.enum(['client', 'internal']);
export type FirmFileCopy = z.infer<typeof FirmFileCopy>;

/** What the reader must know about a line. */
export const FirmFileMark = z.enum(['rate_needed', 'estimated', 'example_rate']);
export type FirmFileMark = z.infer<typeof FirmFileMark>;
export const FIRM_FILE_MARK_TEXT: Readonly<Record<FirmFileMark, string>> = Object.freeze({
  rate_needed: 'Rate needed',
  estimated: 'Quantity is an estimate. Measure on site before ordering',
  example_rate: 'Example rate, not a price',
});

const words = z.string().max(4_000);

export const FirmFileChange = z
  .object({
    from_version: z.number().int().min(1),
    from_total: Money,
    difference: Money,
    lines: z.array(
      z
        .object({
          kind: z.enum(['added', 'removed', 'changed']),
          room: z.string().nullable(),
          label: z.string(),
          before: z.string().nullable(),
          after: z.string().nullable(),
          difference: Money,
        })
        .strict(),
    ),
    /** GST, discounts on the whole quote and rounding: what the lines do not explain. */
    rest: Money,
    other: z.array(
      z.object({ title: z.string(), before: z.array(words), after: z.array(words) }).strict(),
    ),
  })
  .strict();
export type FirmFileChange = z.infer<typeof FirmFileChange>;

export const FirmFile = z
  .object({
    schema: z.literal('firm-file-1'),
    copy: FirmFileCopy,
    job: z.string(),
    client: z.string(),
    made_on: z.iso.date(),
    /** The day the rates are of: when the version was made final, or today for a draft. */
    rates_on: z.iso.date(),
    draft: z.boolean(),
    /** Why it cannot be sent yet. Empty when nothing is missing. */
    missing: z.array(z.string()),
    tax_words: z.string(),
    quote: QuoteDocument,
    marks: z.array(z.object({ line_id: z.uuid(), marks: z.array(FirmFileMark).min(1) }).strict()),
    scope: z.array(
      z
        .object({
          category: ScopeCategory,
          name: z.string(),
          state: ScopeState,
          note: z.string().nullable(),
        })
        .strict(),
    ),
    change: FirmFileChange.nullable(),
    /** SHA-256 of what the client copy says. The same on the PDF, the Excel file and the page. */
    content_hash: z.string().regex(/^[0-9a-f]{64}$/),
    internal: z
      .object({
        lines: z.array(
          z
            .object({
              line_id: z.uuid(),
              rate_from: z.string(),
              plan_version: z.number().int().nullable(),
              note: z.string().nullable(),
            })
            .strict(),
        ),
        change_reason: z.string().nullable(),
        notes: z.array(z.string()),
      })
      .strict()
      .nullable(),
  })
  .strict()
  .refine((f) => (f.copy === 'internal') === (f.internal !== null), {
    error: 'only the internal copy holds internal facts',
  });
export type FirmFile = z.infer<typeof FirmFile>;

export const FirmFileFormat = z.enum(['pdf', 'xlsx']);
export type FirmFileFormat = z.infer<typeof FirmFileFormat>;
export const FirmClientFileCreate = z.object({ format: FirmFileFormat }).strict();
export type FirmClientFileCreate = z.infer<typeof FirmClientFileCreate>;
export const FirmFileExport = EstimateExport;
export type FirmFileExport = z.infer<typeof FirmFileExport>;

/** What a row of `project_estimate_exports` is. `pdf` is the plain PDF of INT-04. */
export const EstimateExportKind = z.enum(['pdf', 'client_pdf', 'client_xlsx', 'internal_xlsx']);
export type EstimateExportKind = z.infer<typeof EstimateExportKind>;

export const FIRM_FILE_WORDS = Object.freeze({
  title: 'Files for this quote',
  open: 'PDF and Excel files',
  draft: 'Draft',
  incomplete: 'Incomplete',
  internal: 'Internal copy. Not for the client',
  forClient: (client: string, job: string) => `For ${client}. ${job}`,
  rates: (day: string) => `Rates of ${day}`,
  noInvoice: 'This is a quotation, not a tax invoice.',
  included: 'What is included',
  noScope: 'Not stated which kinds of work are included, left out or done by others.',
  changes: (version: number) => `Changes since version ${version}`,
  partial: 'Without the lines that still need a rate',
  goesOn: (room: string) => `${room}, continued`,
  rest: 'GST, discounts and rounding',
  check: (hash: string) => `Content check ${hash}`,
  noCost: 'Tatva holds no buying price and no margin of this firm, so none is shown.',
});

const money = (paise: number) => ({ paise, display: formatInr(paise) });

type Line = QuoteDocument['rooms'][number]['lines'][number];
const lineWords = (l: Line) =>
  [
    l.label,
    `${l.quantity} ${unitWords(l.unit)} at ${l.rate.display}`,
    ...(l.discount.paise > 0 ? [`discount ${l.discount.display}`] : []),
    l.amount.display,
  ].join(', ');

/** What changed between two versions, line by line. The differences add up to the difference in total. */
export function firmFileChange(
  before: QuoteDocument,
  after: QuoteDocument,
  dateInWords: (iso: string) => string,
): FirmFileChange {
  const flat = (doc: QuoteDocument) =>
    new Map(doc.rooms.flatMap((r) => r.lines.map((l) => [l.line_id, { room: r.room, l }])));
  const [old, now] = [flat(before), flat(after)];
  const lines: FirmFileChange['lines'] = [];
  for (const [id, b] of old) {
    const a = now.get(id);
    const [was, is] = [lineWords(b.l), a ? lineWords(a.l) : null];
    if (a && was === is && a.room === b.room) continue;
    lines.push({
      kind: a ? 'changed' : 'removed',
      room: (a ?? b).room,
      label: (a ?? b).l.label,
      before: was,
      after: is,
      difference: money((a?.l.amount.paise ?? 0) - b.l.amount.paise),
    });
  }
  for (const [id, a] of now)
    if (!old.has(id))
      lines.push({
        kind: 'added',
        room: a.room,
        label: a.l.label,
        before: null,
        after: lineWords(a.l),
        difference: a.l.amount,
      });
  const difference = after.totals.total.paise - before.totals.total.paise;
  return {
    from_version: before.version,
    from_total: before.totals.total,
    difference: money(difference),
    lines,
    rest: money(difference - lines.reduce((sum, l) => sum + l.difference.paise, 0)),
    other: quoteChanges(before, after, dateInWords),
  };
}

/** How GST stands in the quote, in words. */
export function firmFileTaxWords(quote: QuoteDocument): string {
  const t = quote.totals;
  const gst =
    t.tax.paise === 0
      ? 'No GST is in this total.'
      : t.subtotal.paise + t.round_off.paise === t.total.paise
        ? `The rates include GST. ${t.tax.display} of the total is GST.`
        : `GST is added to the rates: ${t.tax.display}.`;
  return `${gst} ${FIRM_FILE_WORDS.noInvoice}`;
}

export const scopeRows = (scope: QuoteScope | null): FirmFile['scope'] =>
  (scope?.rows ?? []).map((r) => ({
    category: r.category,
    name: BOQ_CATEGORY_LABEL[r.category as BoqCategory],
    state: r.state,
    note: r.note,
  }));

/** A line's marks as words, for the page and both files. */
export const marksOf = (file: Pick<FirmFile, 'marks'>): ReadonlyMap<string, string[]> =>
  new Map(file.marks.map((m) => [m.line_id, m.marks.map((k) => FIRM_FILE_MARK_TEXT[k])]));

/** "Draft, incomplete", "Draft", or null for a version made final. */
export const firmFileState = (file: Pick<FirmFile, 'draft' | 'missing'>): string | null =>
  !file.draft
    ? null
    : file.missing.length > 0
      ? `${FIRM_FILE_WORDS.draft}, ${FIRM_FILE_WORDS.incomplete.toLowerCase()}`
      : FIRM_FILE_WORDS.draft;

export const roomName = (room: string | null): string => room ?? QUOTE_WORDS.noRoom;
