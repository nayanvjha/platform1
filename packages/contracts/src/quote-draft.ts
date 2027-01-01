import {
  FeeBasis,
  formatInr,
  GST_RATES_VALIDATED,
  LineTax,
  MAX_LINE_RATE_PAISE,
  priceFeeOption,
  priceQuotation,
  QuotationPricingInput,
  stateCodeFromGstin,
  type Discount,
  type GstContext,
} from './quotation-engine';
import {
  FeeOptionsPut,
  PRICING_ISSUE_TEXT,
  PricedDraftBody,
  QuoteDocument,
  type Money,
  type PricedDraftLine,
} from './quotation-studio';
import { z } from './zod';

/**
 * INT-05 FR-3: what the quote builder opens with. `GET /projects/{id}/estimates/draft/priced`: the
 * saved draft, or the newest version ready to be revised, or a blank one. Reading it writes nothing.
 */
export const QuoteDraft = z
  .object({
    job_id: z.uuid(),
    job_title: z.string(),
    client_name: z.string(),
    /** The version this draft is, or will be once saved. */
    version: z.number().int().min(1),
    /** A draft of this version is stored already. */
    saved: z.boolean(),
    /** From version 2 the send needs a reason. */
    needs_reason: z.boolean(),
    /** The professional's business details are filled in. */
    business_ready: z.boolean(),
    /** The professional has a GSTIN, so a line may carry GST. */
    gst_registered: z.boolean(),
    body: PricedDraftBody.required({ milestones: true }),
    fee_options: FeeOptionsPut.shape.options,
    /**
     * The stages both people have confirmed. They stay in the quote as they are. Only for a client
     * that lists `CLIENT_FEATURE.confirmedStages`: installed apps refuse a field they do not know.
     */
    confirmed_stages: z.array(z.uuid()).optional(),
    /** The stored draft with its figures; null until something is saved. */
    document: QuoteDocument.nullable(),
  })
  .strict();
export type QuoteDraft = z.infer<typeof QuoteDraft>;
export type QuoteDraftBody = QuoteDraft['body'];
export type DraftFeeOption = QuoteDraft['fee_options'][number];

/** The rule a send breaks when it leaves out a stage both people have confirmed. */
export const CONFIRMED_STAGE_MISSING = 'confirmed_stage_missing';

/** The names of the confirmed stages a send was refused for; empty for any other refusal. */
export const missingStages = (details: Record<string, unknown>): string[] =>
  (Array.isArray(details.issues) ? details.issues : []).flatMap(
    (i: { rule?: unknown; stage?: unknown } | null) =>
      i?.rule === CONFIRMED_STAGE_MISSING && typeof i.stage === 'string' ? [i.stage] : [],
  );

/** What was kept on a phone, with any confirmed stage it leaves out put back from the draft. */
export function keepConfirmed(
  milestones: QuoteDraftBody['milestones'],
  draft: Pick<QuoteDraft, 'body' | 'confirmed_stages'>,
): QuoteDraftBody['milestones'] {
  const fixed = new Set(draft.confirmed_stages ?? []);
  const all = [...milestones];
  for (const m of draft.body.milestones) {
    if (!m.milestone_key || !fixed.has(m.milestone_key)) continue;
    if (all.some((x) => x.milestone_key === m.milestone_key)) continue;
    const at = all.findIndex((x) => x.planned_date > m.planned_date);
    all.splice(at < 0 ? all.length : at, 0, m);
  }
  return all;
}

/** One thing to put right, and the part of the builder it is in. */
export interface DraftProblem {
  /** `line:<key>`, `fee:<n>`, `stage:<n>`, `details` or `lines`. */
  at: string;
  text: string;
}

export const QUOTE_BUILDER_WORDS = Object.freeze({
  gstinForLines: (n: number) =>
    `${n} lines charge GST. Add your GSTIN first, or take GST off those lines.`,
  title: 'Quote',
  list: 'Quotes',
  listEmpty: 'No quotes yet. A quote starts from a job.',
  start: 'Start a quote',
  startHelp: 'Jobs with no quote yet.',
  details: 'Business details',
  detailsHelp: 'Printed on every quote you send. Saved once.',
  detailsNeeded: 'Add your business details before you send.',
  logo: 'Print my profile logo on my quotes',
  rates: 'Rate library',
  ratesHelp: 'Your own rooms, items and rates. Only you can see them.',
  rooms: 'Items by room',
  addLine: 'Add an item',
  rateNeeded: 'Rate needed',
  /** Beside a total that leaves lines with no rate out. */
  soFar: (n: number) => `so far. ${n === 1 ? 'One item needs' : `${n} items need`} a rate`,
  addFromRates: 'Add from your rates',
  removeLine: (name: string) => `Remove ${name}`,
  noLines: 'Add at least one item.',
  addFee: 'Add a fee option',
  feeMax: 'A quote can hold 3 fee options.',
  addStage: 'Add a milestone',
  /** Beside a stage both people have confirmed: it cannot be changed or removed. */
  stageConfirmed: 'Already confirmed, so it stays as agreed.',
  stageConfirmedShort: 'Confirmed',
  /** A send refused because the quote leaves out a confirmed stage. */
  stageMissing: (names: readonly string[]) =>
    `${names.map((n) => `"${n}"`).join(' and ')} ${names.length === 1 ? 'is' : 'are'} already confirmed, so ${names.length === 1 ? 'it has' : 'they have'} to stay in the quote. Open the quote again to put ${names.length === 1 ? 'it' : 'them'} back.`,
  stageShare: 'Share of the total, with the fee (%)',
  validity: 'Valid until',
  place: 'State where the work is done',
  send: 'Send this quote',
  sendCheck: 'Before you send',
  sendTitle: (client: string) => `Send this quote to ${client}?`,
  sendBody: (client: string, version: number, total: string, fees: readonly string[]) =>
    `${client} will see version ${version} with a total of ${total}.${
      fees.length ? ` The fee option chosen is added: ${fees.join(', ')}.` : ''
    } Once sent, this version cannot be changed. You can revise it as a new version.`,
  keepEditing: 'Keep editing',
  noGstin: 'Your business details have no GSTIN, so this quote adds no GST.',
  goTo: 'Go to it',
  reason: 'What changed in this version',
  reasonNeeded: 'Say what changed in this version.',
  sent: (number: string | null) => (number ? `Quote ${number} sent` : 'Quote sent'),
  copyLink: 'Copy link',
  copied: 'Link copied. It works for 30 days.',
  whatsapp: 'Share to WhatsApp',
  pdf: 'Get the PDF',
  revise: 'Revise this quote',
  saving: 'Saving',
  saved: 'Saved',
  notSaved: 'Not saved to Tatva yet',
  /** Something is missing, so the connection is not the reason it waits. */
  notSavedMissing: (what: string) => `Not saved yet. ${what}`,
  notSavedHelp: 'Your changes are kept here and saved when you are connected.',
  viewed: (n: number) =>
    n === 0 ? 'Link not opened yet' : `Link opened ${n} ${n === 1 ? 'time' : 'times'}`,
  indicated: (option: string) => `Client is leaning to: ${option}. This is not an acceptance.`,
  declined: (reason: string) => `Reason: ${reason}`,
  status: {
    draft: 'Draft',
    sent: 'Sent',
    accepted: 'Accepted',
    declined: 'Declined',
    expired: 'Expired',
    superseded: 'Superseded',
  },
  linkGone: 'This link does not work any more. Ask for a new one.',
  linkChoose: 'Tell them which option you are leaning to',
  linkChosen: 'Sent. This is not an acceptance.',
  linkAccept: 'To accept this quote, sign in to Tatva and open the job.',
});

/** Paise from what a person typed ("1,250.50"); null when it is not an amount. */
export function paiseFromText(typed: string): number | null {
  const plain = typed.replace(/[,\s₹]/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(plain)) return null;
  const [whole, part = ''] = plain.split('.');
  const paise = Number(whole) * 100 + Number(part.padEnd(2, '0'));
  return paise <= MAX_LINE_RATE_PAISE ? paise : null;
}
/** The same amount as a person types it. */
export const paiseAsText = (paise: number): string =>
  paise % 100 === 0
    ? String(paise / 100)
    : `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, '0')}`;

/** A number with at most two decimals, or null. */
export function numberFromText(typed: string): number | null {
  const plain = typed.replace(/[,\s]/g, '');
  return /^\d{1,7}(\.\d{1,2})?$/.test(plain) ? Number(plain) : null;
}

/** An empty line for one room. The GST rate is left for the professional: it is never guessed. */
export const blankDraftLine = (line_key: string, room: string | null): PricedDraftLine => ({
  line_key,
  room,
  kind: 'item',
  label: '',
  unit: 'nos',
  rate_paise: 0,
  spec: null,
  source: null,
  description: null,
  pricing_method: 'unit',
  quantity: 1,
  length: null,
  width: null,
  discount: null,
  tax_treatment: 'taxable',
  tax_rate_percent: null,
});

/** A line priced another way keeps only what that way uses. */
export function withMethod(
  l: PricedDraftLine,
  method: PricedDraftLine['pricing_method'],
): PricedDraftLine {
  if (method === 'area')
    return {
      ...l,
      pricing_method: method,
      unit: l.unit === 'sq_m' ? 'sq_m' : 'sq_ft',
      quantity: null,
    };
  if (method === 'lump_sum')
    return { ...l, pricing_method: method, unit: 'lot', quantity: null, length: null, width: null };
  return { ...l, pricing_method: method, quantity: l.quantity ?? 1, length: null, width: null };
}

/** What stops the draft being stored at all. While any is open the last saved copy stays. */
export function storeProblems(
  body: QuoteDraftBody,
  fees: readonly DraftFeeOption[],
): DraftProblem[] {
  const out: DraftProblem[] = [];
  for (const l of body.lines) {
    const at = `line:${l.line_key}`;
    const name = l.label.trim();
    if (!name) out.push({ at, text: 'Give this item a name.' });
    if (l.pricing_method === 'unit' && !l.quantity)
      out.push({ at, text: `${name || 'Item'}: ${PRICING_ISSUE_TEXT.line_quantity_missing}` });
    if (l.pricing_method === 'area' && (!l.length || !l.width))
      out.push({ at, text: `${name || 'Item'}: ${PRICING_ISSUE_TEXT.line_dimensions_missing}` });
  }
  fees.forEach((f, i) => {
    if (!f.title.trim()) out.push({ at: `fee:${i}`, text: `Fee option ${i + 1}: give it a name.` });
  });
  const percents = body.milestones.reduce(
    (n, m) => n + (m.amount.basis === 'percent' ? Math.round(m.amount.percent * 100) : 0),
    0,
  );
  body.milestones.forEach((m, i) => {
    const at = `stage:${i}`;
    const name = m.title.trim() || `Milestone ${i + 1}`;
    if (!m.title.trim()) out.push({ at, text: `${name}: give it a name.` });
    if (!m.planned_date) out.push({ at, text: `${name}: choose a date.` });
    if (m.amount.basis === 'percent' && !(m.amount.percent > 0))
      out.push({ at, text: `${name}: enter its share.` });
    // Tatva refuses to store stages out of order, so this is said before a save is tried.
    if (i > 0 && m.planned_date && m.planned_date < body.milestones[i - 1]!.planned_date)
      out.push({ at, text: `${name}: this date is before the one above it.` });
  });
  if (percents > 10_000)
    out.push({ at: 'stage:0', text: 'The milestones come to more than 100% of the total.' });
  return out;
}

/** Why Tatva refused to store a draft, from the rules named in its answer. */
export function saveRefusal(code: string, details: Record<string, unknown> = {}): string {
  const rules = Array.isArray(details.issues)
    ? details.issues.map((i: { rule?: unknown } | null) => i?.rule)
    : [];
  if (code === 'BLOCKED_TEXT')
    return 'Remove phone numbers and links from the names and descriptions.';
  // The first is a job's own rule, the others the pricing engine's: they mean the same to a person.
  if (['amounts_over_total', 'sum_over_payable', 'percent_over_100'].some((r) => rules.includes(r)))
    return 'The milestones come to more than the total. A confirmed one counts at its agreed amount.';
  if (rules.includes('dates_out_of_order'))
    return 'A milestone has a date before the one above it.';
  return 'Tatva could not save this. Check the last thing you changed.';
}

/** Everything still open before a send, in the order it is met on the page. */
export function sendProblems(
  draft: Pick<QuoteDraft, 'business_ready' | 'needs_reason' | 'confirmed_stages'>,
  body: QuoteDraftBody,
  fees: readonly DraftFeeOption[],
  document: Pick<QuoteDocument, 'issues'> | null,
  reason: string,
  today: string,
): DraftProblem[] {
  const out: DraftProblem[] = [];
  const W = QUOTE_BUILDER_WORDS;
  if (!draft.business_ready) out.push({ at: 'business', text: W.detailsNeeded });
  if (body.lines.length === 0) out.push({ at: 'lines', text: W.noLines });
  out.push(...storeProblems(body, fees));
  const nameOf = new Map(body.lines.map((l) => [l.line_key, l.label.trim() || 'Item']));
  for (const l of body.lines)
    if (l.label.trim() && l.rate_paise === 0)
      out.push({ at: `line:${l.line_key}`, text: `${l.label.trim()}: enter the rate.` });
  // One cause on many lines is said once, with the way to the GSTIN.
  const noGstin = (document?.issues ?? []).filter(
    (i) => i.code === 'tax_on_unregistered_supplier' && i.line_id && nameOf.has(i.line_id),
  );
  if (noGstin.length > 1) out.push({ at: 'business', text: W.gstinForLines(noGstin.length) });
  for (const i of document?.issues ?? []) {
    if (noGstin.length > 1 && i.code === 'tax_on_unregistered_supplier') continue;
    const name = i.line_id ? nameOf.get(i.line_id) : undefined;
    // A line taken out since the last save has nothing left to put right.
    if (i.line_id && !name) continue;
    out.push({
      at: i.line_id ? `line:${i.line_id}` : 'details',
      text: name ? `${name}: ${i.message}` : i.message,
    });
  }
  // A confirmed stage is done, so its date may have passed and is not theirs to change.
  const fixed = new Set(draft.confirmed_stages ?? []);
  body.milestones.forEach((m, i) => {
    if (m.milestone_key && fixed.has(m.milestone_key)) return;
    if (m.planned_date && m.planned_date < today)
      out.push({
        at: `stage:${i}`,
        text: `${m.title.trim() || `Milestone ${i + 1}`}: this date has passed.`,
      });
  });
  if (draft.needs_reason && !reason.trim()) out.push({ at: 'reason', text: W.reasonNeeded });
  return out.filter((p, i) => out.findIndex((q) => q.at === p.at && q.text === p.text) === i);
}

/** The GST choices of one line, as `treatment` or `taxable:<rate>`. */
export const LINE_TAX_CHOICES: readonly { value: string; label: string }[] = Object.freeze([
  { value: '', label: 'Choose the GST rate' },
  ...GST_RATES_VALIDATED.map((r) => ({ value: `taxable:${r}`, label: `GST ${r}%` })),
  { value: 'exempt', label: 'Exempt from GST' },
  { value: 'non_taxable', label: 'Not a GST supply' },
]);
export function lineTaxValue(t: {
  tax_treatment: PricedDraftLine['tax_treatment'];
  tax_rate_percent: number | null;
}): string {
  if (t.tax_treatment !== 'taxable') return t.tax_treatment;
  return t.tax_rate_percent === null ? '' : `taxable:${t.tax_rate_percent}`;
}
export function lineTaxFrom(
  value: string,
): Pick<PricedDraftLine, 'tax_treatment' | 'tax_rate_percent'> {
  if (value === 'exempt' || value === 'non_taxable')
    return { tax_treatment: value, tax_rate_percent: null };
  const rate = value.startsWith('taxable:') ? Number(value.slice(8)) : null;
  return { tax_treatment: 'taxable', tax_rate_percent: rate };
}

export type DraftSaveState = 'clean' | 'unsaved' | 'saving' | 'saved' | 'failed';

/**
 * INT-05 FR-10: one save at a time, the newest words win, and nothing is called saved that is not.
 * The phone and the web both drive it; each brings its own request and its own timer.
 */
export function draftSaver(o: {
  save: (body: QuoteDraftBody, fees: DraftFeeOption[]) => Promise<QuoteDocument>;
  onState: (state: DraftSaveState, document?: QuoteDocument, error?: unknown) => void;
  /** Runs `fn` after a pause; returns how to call it off. */
  later: (fn: () => void) => () => void;
}) {
  let answered: QuoteDocument | null = null;
  let latest: { body: QuoteDraftBody; fees: DraftFeeOption[] } | null = null;
  let stop: (() => void) | null = null;
  let running: Promise<boolean> | null = null;
  const storable = () => latest !== null && storeProblems(latest.body, latest.fees).length === 0;
  const work = async (): Promise<boolean> => {
    while (latest) {
      if (!storable()) return false;
      const sent = latest;
      o.onState('saving');
      try {
        const document = await o.save(sent.body, sent.fees);
        answered = document;
        if (latest !== sent) {
          o.onState('unsaved', document);
          continue;
        }
        latest = null;
        o.onState('saved', document);
      } catch (error) {
        o.onState('failed', undefined, error);
        return false;
      }
    }
    return true;
  };
  /** Saves what waits now. True when everything typed has reached Tatva. */
  const flush = (): Promise<boolean> => {
    stop?.();
    stop = null;
    running ??= work().finally(() => {
      running = null;
    });
    return running;
  };
  return {
    change(body: QuoteDraftBody, fees: DraftFeeOption[]) {
      latest = { body, fees };
      stop?.();
      stop = null;
      if (running) return;
      o.onState('unsaved');
      if (storable()) stop = o.later(() => void flush());
    },
    flush,
    /** The figures of the last save, for a check made straight after it. */
    document: () => answered,
    stop() {
      stop?.();
      stop = null;
    },
  };
}

/** What the engine takes for the lines a client sent: the server prices a draft from this too. */
export function pricingInput(
  lines: readonly (PricedDraftLine & { line_key: string })[],
  documentDiscount: Discount | null,
  gst: GstContext,
  roundToRupee: boolean,
): QuotationPricingInput {
  return {
    lines: lines.map((l) => ({
      key: l.line_key,
      room: l.room,
      method: l.pricing_method,
      quantity: l.pricing_method === 'unit' ? l.quantity : null,
      length: l.pricing_method === 'area' ? l.length : null,
      width: l.pricing_method === 'area' ? l.width : null,
      rate_paise: l.rate_paise,
      discount: l.discount,
      tax: { treatment: l.tax_treatment, rate_percent: l.tax_rate_percent },
    })),
    document_discount: documentDiscount,
    gst,
    round_to_rupee: roundToRupee,
  };
}

/** A draft's figures before Tatva has stored it. */
export interface LiveFigures {
  amounts: Map<string, string>;
  tax_rows: QuoteDocument['tax_rows'];
  total: Money;
  /** Null for an option that cannot be priced yet. */
  fees: (Money | null)[];
}

/**
 * INT-05 FR-3: the total follows each change, worked out on the device by the engine the server
 * stores the draft with. Null while a figure would be a guess: an item with no quantity, or a
 * registered professional whose state is not known yet (`doc` carries it after the first save).
 */
export function liveFigures(
  registered: boolean,
  body: QuoteDraftBody,
  fees: readonly DraftFeeOption[],
  doc: QuoteDocument | null,
): LiveFigures | null {
  const supplier = registered ? stateCodeFromGstin(doc?.business?.gstin) : null;
  if (body.lines.length === 0 || (registered && supplier === null)) return null;
  const gst: GstContext = {
    mode: body.gst_mode,
    supplier_state_code: supplier,
    place_of_supply_state_code: body.place_of_supply_state_code,
  };
  const input = QuotationPricingInput.safeParse(
    pricingInput(
      body.lines.map((l, i) => ({ ...l, line_key: l.line_key ?? String(i) })),
      body.document_discount,
      gst,
      body.round_to_rupee,
    ),
  );
  if (!input.success) return null;
  const p = priceQuotation(input.data);
  if (
    p.issues.some((i) =>
      ['line_quantity_missing', 'line_dimensions_missing', 'line_zero_quantity'].includes(i.code),
    )
  )
    return null;
  const money = (paise: number): Money => ({ paise, display: formatInr(paise) });
  const orNull = (paise: number | null) => (paise === null ? null : money(paise));
  return {
    amounts: new Map(
      p.lines.map((l) => [l.key, formatInr(l.gross_paise - l.line_discount_paise)] as const),
    ),
    tax_rows: p.tax_rows.map((r) => ({
      rate_percent: r.rate_percent,
      taxable: money(r.taxable_paise),
      cgst: orNull(r.cgst_paise),
      sgst: orNull(r.sgst_paise),
      igst: orNull(r.igst_paise),
      tax: money(r.tax_paise),
    })),
    total: money(p.total_paise),
    fees: fees.map((f) => {
      const basis = FeeBasis.safeParse(f.basis);
      const tax = LineTax.safeParse(f.tax);
      return basis.success && tax.success
        ? money(priceFeeOption(basis.data, tax.data, gst, body.round_to_rupee).total_paise)
        : null;
    }),
  };
}
