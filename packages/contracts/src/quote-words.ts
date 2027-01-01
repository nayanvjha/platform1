import { QUOTATION_UNIT_LABEL } from './pro-tools';
import { formatInr } from './quotation-engine';
import { FEE_OPTION_REQUIRED, type Money, type QuoteDocument } from './quotation-studio';

/** "running ft", never the stored "running_ft". Words already plain are left as they are. */
export const unitWords = (unit: string): string =>
  (QUOTATION_UNIT_LABEL as Record<string, string | undefined>)[unit] ?? unit;

/**
 * INT-05 to INT-07: the words the phone and the web both show, kept once so the two never drift.
 * Tatva records what was agreed and handles no money; no word here offers a payment, and no quote
 * is ever called the best or recommended.
 */
export const QUOTE_WORDS = Object.freeze({
  record: 'Tatva records this document; it does not handle payments.',
  total: 'Total',
  subtotal: 'Before GST',
  discount: 'Discount',
  gst: 'GST',
  roundOff: 'Round off',
  taxRow: (rate: number, taxable: string) => `GST ${rate}% on ${taxable}`,
  cgstSgst: (c: string, s: string) => `CGST ${c}, SGST ${s}`,
  igst: (i: string) => `IGST ${i}`,
  number: (n: string | null, version: number) =>
    n ? `${n}, version ${version}` : `Version ${version}`,
  validUntil: (day: string) => `Valid until ${day}`,
  expired: 'Expired',
  expiredAsk: (name: string) => `Expired. Ask ${name} for a new version.`,
  message: (name: string) => `Message ${name}`,
  verified: 'Verified professional. Tatva checked their identity.',
  notVerified: 'Not verified by Tatva yet.',
  tabs: { quote: 'Quote', shopping: 'Shopping list', compare: 'Compare' },
  tabsLabel: 'Parts of this quote',
  noRoom: 'Whole home',
  roomTotal: (room: string, total: string) => `${room}, total ${total}`,
  quantity: (q: string, unit: string, rate: string) => `${q} ${unitWords(unit)} at ${rate}`,
  lineDiscount: (d: string) => `Discount ${d}`,
  options: 'Fee options',
  optionsHelp: 'Choose one before you accept. Its fee is added to the total above.',
  /** Where options are only read, or listed beside a total that leaves them out. */
  optionsAdded: 'The fee you choose is added to the total.',
  /** Beside the agreed amount of an accepted quote. */
  acceptedWith: (option: string | null) => (option ? `Accepted, with ${option}` : 'Accepted'),
  changesTitle: 'Changes to the quote',
  stagesChanged: 'Milestones changed',
  optionsChanged: 'Fee options changed',
  before: 'Before',
  none: 'None',
  totalWith: (option: string) => `Total with ${option}`,
  gstChanged: 'GST changed',
  chooseToAccept: 'Open the quote to choose and accept',
  /** Beside a total that leaves the fee options out. */
  plusFee: 'Plus the fee option, once chosen',
  optionsExtra: 'Fee options, added to the total',
  optionLine: (fee: string, tax: string) => `Fee ${fee}, GST ${tax}`,
  scope: 'Scope',
  deliverables: 'What you get',
  exclusions: 'Not included',
  /** Read by the homeowner, the professional and anyone with the link, so it names nobody. */
  chosen: 'Chosen when the quote was accepted',
  milestones: 'Milestones',
  milestonesFor: (option: string) => `Amounts for ${option}`,
  stagesDepend: 'Stage amounts depend on the fee option chosen.',
  /** Printed on the PDF of a quote that waits for an answer. */
  amountsDepend: 'Amounts depend on the option you choose',
  /** Said, never scaled away: the stages carry less than the agreed amount. */
  unstaged: (amount: string) => `${amount} is not in any stage yet.`,
  /** To the professional, when the quote is refused at sending. */
  stagesOverSend: (options: readonly string[]) =>
    `The milestones come to more than ${options.map((o) => `"${o}"`).join(' and ') || 'a fee option'}. Change the milestones or that option, then send.`,
  /** To the homeowner, for a quote sent before that was refused. */
  stagesOverAccept: (option: string) =>
    `The milestones come to more than ${option ? `"${option}"` : 'the total'}, so it cannot be accepted. Ask for a new version.`,
  toAgree: (amount: string) => `Amount you will agree: ${amount}`,
  agreedTotal: 'Agreed total',
  agreedParts: (work: string, option: string, fee: string) =>
    `${work} for the quote and ${fee} for ${option}`,
  milestonesNote: 'Records only. Tatva does not handle this money.',
  terms: 'Terms',
  /** Also read before the quote is accepted, so it never says they are agreed. */
  paymentTerms: 'Payment terms',
  shoppingEmpty: 'This quote has no items to buy.',
  shoppingHelp: 'Items named in this quote, with their quantity. Tatva does not sell them.',
  compareOpen: 'Compare with another quote',
  compareTitle: 'Compare quotes',
  comparePick: 'Choose two or three quotes for this project.',
  compareNone: 'A second quote for this project is needed before you can compare.',
  /** Someone the home is shared with: the figures are not theirs to read. */
  compareNotYours: 'Only the person who received these quotes can compare them.',
  compareFirst: 'First quote chosen. The others are measured against it.',
  compareMax: 'You can compare three quotes at a time.',
  noRoomInQuote: 'Not in this quote',
  open: 'Open this quote',
  accept: 'Accept this quote',
  acceptTitle: 'Accept this quote?',
  acceptBody: 'This records your approval. No payment is made in Tatva.',
  acceptOption: (title: string, total: string) => `Option: ${title}, ${total}`,
  chooseOption: 'Choose a fee option first.',
  declineReason: 'Why (optional)',
  declineReasonHelp: 'The professional reads this. Leave out phone numbers.',
  reasonBlocked: 'Remove phone numbers and links from your note.',
  refused: {
    expired: 'This quote has expired. Ask for a new version.',
    already_accepted: 'You already accepted this quote with another option.',
    fee_option_required: 'This quote has fee options. Choose one, then accept.',
    cancelled: 'This job was cancelled, so its quote cannot be accepted.',
  },
  loadFailed: 'This quote could not be loaded. Try again.',
  offline: "You're offline. Connect to accept this quote.",
});

export const JOB_START_WORDS = Object.freeze({
  title: 'Your job has started',
  /** Every amount on the page carries this. */
  agreed: (amount: string) => `${amount} agreed. Tatva does not handle this money.`,
  people: 'People on this job',
  you: 'You',
  professional: 'Professional',
  checklist: 'First things to do',
  progress: (done: number, total: number) => `${done} of ${total}`,
  done: 'Done',
  open: 'To do',
  hide: 'Hide this list',
  hideHelp: 'It comes back after 7 days if something is still open.',
  waiting: 'Waiting for acceptance',
  waitingBody: 'The job starts when the quote is accepted.',
  note: 'Site address and visit note',
  noteHelp: 'Everyone on this project can read it. Leave out phone numbers.',
  noteSave: 'Save the note',
  noteSaving: 'Saving the note',
  noteFailed: 'The note could not be saved. Try again.',
  linkFirst: 'To do. Choose a project first',
  linkTitle: 'Which project is this job on?',
  linkBody: 'The visit note and family stay on the project, so the job needs one.',
  /** What choosing one shows the professional: said before the choice, never after. */
  linkShows:
    'This shares nothing from the project with your professional. What you shared in the chat stays shared.',
  linkPeople: "Everyone on the project will see this job and its professional's name.",
  linkChoose: 'Choose a project',
  linkSave: 'Put the job on this project',
  /** Tells two projects of one name apart: "1 plan, changed 12 Dec 2026". */
  linkOption: (plans: number, changed: string) =>
    `${plans === 0 ? 'No plans yet' : plans === 1 ? '1 plan' : `${plans} plans`}, changed ${changed}`,
  linkOnce: 'The job cannot be moved to another project later.',
  linkNew: 'Start a project for this job',
  linkNewName: 'Project name',
  linkCreate: 'Create the project',
  linkNone: 'You have no projects yet.',
  linkLoading: 'Loading your projects',
  linkSaving: 'Putting the job on the project',
  linkCreateFailed: 'The project could not be created. Try again.',
  linkFailed: 'The job could not be put on the project. Try again.',
  dates: 'Milestone dates',
  datesBody:
    'These are the dates as they stand now. Confirm them, or ask your professional to change them.',
  datesNone: 'No milestones were agreed. Ask your professional for dates.',
  datesConfirm: 'These dates suit me',
  datesSaving: 'Saving',
  datesAsk: 'Ask to change the dates',
  datesAskNone: 'Ask for dates',
  datesPrefill: 'About the milestone dates: ',
  datesChanged: 'A date has just changed. Look at the dates again, then confirm.',
  datesFailed: 'That could not be saved. Try again.',
  openJob: 'Open the job',
  milestone: (n: number, of: number, title: string, due: string, state: string) =>
    `Milestone ${n} of ${of}, ${title}, due ${due}, ${state}`,
  weeklySource: 'From your job records',
  failed: 'This job could not be loaded. Try again.',
  offline: "You're offline. Connect to change this.",
});

export const JOURNEY_WORDS = Object.freeze({
  title: 'Where this project is',
  step: (n: number, of: number, name: string, state: string) =>
    `Step ${n} of ${of}, ${name}, ${state.toLowerCase()}`,
  notNeeded: 'Not needed',
  notNeededFor: (name: string) => `Mark ${name} as not needed`,
  needed: 'Needed after all',
  neededFor: (name: string) => `Mark ${name} as needed`,
  failed: 'The steps could not be loaded. Try again.',
  saveFailed: 'That could not be saved. Try again.',
});

export const PANEL_WORDS = Object.freeze({
  title: 'Project Brain',
  brain: 'Brain',
  asOf: (time: string) => `As of ${time}`,
  conflict: 'Needs your decision',
  keepA: 'Keep my budget',
  keepB: 'Keep the quote',
  ask: 'Ask my professional',
  showAll: (n: number) => `Show all ${n}`,
  showLess: 'Show fewer',
  source: (label: string) => `Source: ${label}`,
  openSource: (label: string, fact: string) => `${label}. Open the record for: ${fact}`,
  none: 'Nothing here yet.',
  empty: 'Nothing here yet. Add your brief, and what this project knows shows here.',
  emptyAction: 'Add your brief',
  remembers: (n: number) =>
    n === 1 ? 'Tatva remembers 1 thing you approved' : `Tatva remembers ${n} things you approved`,
  failed: 'The Project Brain could not be loaded. Try again.',
  offline: "You're offline. Connect to decide this.",
  professionalNote: 'You see what was shared with you, your quote and your job.',
});

export interface ShoppingRow {
  key: string;
  room: string;
  label: string;
  detail: string | null;
  quantity: string;
}

/** The quote's `item` lines, room by room. Quantities are the professional's own. */
export function shoppingList(doc: Pick<QuoteDocument, 'rooms'>): ShoppingRow[] {
  return doc.rooms.flatMap((r) =>
    r.lines
      .filter((l) => l.kind === 'item')
      .map((l) => ({
        key: l.line_id,
        room: r.room ?? QUOTE_WORDS.noRoom,
        label: l.label,
        detail: l.description,
        quantity: `${l.quantity} ${unitWords(l.unit)}`,
      })),
  );
}

type StagedQuote = Pick<QuoteDocument, 'status' | 'fee_options' | 'milestones' | 'totals'>;

/** What of the agreed amount no stage carries yet. 0 with no stages, or when they carry it all. */
export const unstagedPaise = (agreedPaise: number, stagePaise: readonly number[]): number =>
  stagePaise.length === 0 ? 0 : Math.max(0, agreedPaise - stagePaise.reduce((a, b) => a + b, 0));

/** The same in words, or null when there is nothing to say. */
export function unstagedLine(agreedPaise: number, stagePaise: readonly number[]): string | null {
  const rest = unstagedPaise(agreedPaise, stagePaise);
  return rest === 0 ? null : QUOTE_WORDS.unstaged(formatInr(rest));
}

/**
 * What accepting with this option agrees: the quote's total plus the option's, and the stages of that
 * (FD-2026-12-23-C). The figures are the server's
 * own, from the calculation that writes the milestones on acceptance, and are never worked out here.
 * Null when no option is chosen, or when its stages did not come with the quote.
 */
export function agreedPreview(
  doc: StagedQuote,
  optionId: string | null,
): {
  option: string;
  amount: Money;
  /** The amount in words, part by part. */
  parts: string;
  stages: { title: string; amount: Money; planned_date?: string }[];
  /** The stages come to more than the amount: the server refuses to accept or send it. */
  over: boolean;
} | null {
  const option = doc.fee_options.find((o) => o.fee_option_id === optionId);
  if (!option?.agreed || option.stages?.length !== doc.milestones.length) return null;
  const amounts = option.stages;
  return {
    option: option.title,
    amount: option.agreed,
    parts: QUOTE_WORDS.agreedParts(doc.totals.total.display, option.title, option.total.display),
    stages: doc.milestones.map((m, i) => ({
      title: m.title,
      amount: amounts[i]!,
      ...(m.planned_date ? { planned_date: m.planned_date } : {}),
    })),
    over: amounts.reduce((a, s) => a + s.paise, 0) > option.agreed.paise,
  };
}

/** What an accepted quote was agreed at, its fee option included. Null when no option was chosen. */
export const agreedOf = (doc: StagedQuote & { chosen_fee_option_id?: string | null }) =>
  doc.status === 'accepted' ? agreedPreview(doc, doc.chosen_fee_option_id ?? null) : null;

/** True while fee options exist and none is chosen: a share of the total has no amount yet. */
export const stagesOpen = (doc: StagedQuote, optionId: string | null): boolean =>
  doc.fee_options.length > 0 && doc.status !== 'accepted' && agreedPreview(doc, optionId) === null;

/** What to write beside each stage: its amount, or its percentage while the amount is still open. */
export function stageAmountsFor(doc: StagedQuote, optionId: string | null): string[] {
  const agreed = agreedPreview(doc, optionId);
  const open = stagesOpen(doc, optionId);
  return doc.milestones.map((m, i) =>
    open && m.percent !== undefined
      ? `${m.percent}%`
      : (agreed?.stages[i]!.amount ?? m.amount).display,
  );
}

/** The part of the amount that is in no stage, in words. Null while the amount is still open. */
export function quoteUnstagedLine(doc: StagedQuote, optionId: string | null): string | null {
  if (stagesOpen(doc, optionId)) return null;
  const agreed = agreedPreview(doc, optionId);
  return agreed
    ? unstagedLine(
        agreed.amount.paise,
        agreed.stages.map((s) => s.amount.paise),
      )
    : unstagedLine(
        doc.totals.total.paise,
        doc.milestones.map((m) => m.amount.paise),
      );
}

/** What two versions of a quote say about its fee options, stages and GST, where they differ. */
export function quoteChanges(
  before: QuoteDocument,
  after: QuoteDocument,
  dateInWords: (iso: string) => string,
): { title: string; before: string[]; after: string[] }[] {
  // Compared by what was written, not by what is shown: once an option is chosen a stage reads as an
  // amount instead of a share, though nobody changed it.
  type Said = { key: string; words: string }[];
  const options = (doc: QuoteDocument): Said =>
    doc.fee_options.map((o) => {
      const parts = [
        `${o.title}, ${o.total.display}`,
        ...(
          [
            [QUOTE_WORDS.scope, o.scope],
            [QUOTE_WORDS.deliverables, o.deliverables],
            [QUOTE_WORDS.exclusions, o.exclusions],
          ] as const
        ).flatMap(([name, words]) => (words.trim() ? [`${name}: ${words.trim()}`] : [])),
      ];
      const settled = o.fee_option_id === doc.chosen_fee_option_id;
      return {
        key: parts.join('. '),
        words: [...parts, ...(settled ? [QUOTE_WORDS.chosen] : [])].join('. '),
      };
    });
  const stages = (doc: QuoteDocument): Said => {
    const amounts = stageAmountsFor(doc, doc.chosen_fee_option_id ?? null);
    return doc.milestones.map((m, i) => ({
      key: JSON.stringify([
        m.title,
        m.planned_date ?? null,
        m.percent ?? null,
        m.percent === undefined ? m.amount.paise : null,
      ]),
      words: [m.title, amounts[i]!, m.planned_date ? dateInWords(m.planned_date) : null]
        .filter(Boolean)
        .join(', '),
    }));
  };
  const gst = (doc: QuoteDocument): Said => [
    { key: String(doc.totals.tax.paise), words: doc.totals.tax.display },
  ];
  const same = (a: Said, b: Said) =>
    a.length === b.length && a.every((x, i) => x.key === b[i]!.key);
  return (
    [
      [QUOTE_WORDS.optionsChanged, options(before), options(after)],
      [QUOTE_WORDS.stagesChanged, stages(before), stages(after)],
      [QUOTE_WORDS.gstChanged, gst(before), gst(after)],
    ] as const
  ).flatMap(([title, b, a]) =>
    same(b, a) ? [] : [{ title, before: b.map((x) => x.words), after: a.map((x) => x.words) }],
  );
}

/** The fee options a send was refused for (`PROJECT_STATE`, `stages_over_option`). */
export const overOptions = (details: Record<string, unknown>): string[] =>
  Array.isArray(details.options)
    ? details.options.filter((o): o is string => typeof o === 'string')
    : [];

/** Whether the server refused an acceptance because no fee option was chosen. */
export const needsFeeOption = (details: Record<string, unknown>): boolean =>
  Array.isArray(details.issues) &&
  details.issues.some((i: { rule?: unknown } | null) => i?.rule === FEE_OPTION_REQUIRED);

/** The text sent with a quote link. No phone, email or address. */
export function quoteShareText(
  quoteNumber: string | null,
  business: string,
  validUntil: string | null,
): string {
  const name = quoteNumber ? `Quotation ${quoteNumber}` : 'Quotation';
  return `${name} from ${business}${validUntil ? `, valid until ${validUntil}` : ''}`;
}
