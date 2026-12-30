import { unitWords } from '@tatva/contracts';
import { catalogued, t } from '@/lib/t';

/**
 * `QUOTE_WORDS` as the phone's pages read them, from the shared catalogue so Hindi can show. The
 * English is the same (`quote-hindi.test.tsx` checks it). The money notes are not here: they stay
 * in `QUOTE_WORDS`, in English, until the legal wording is checked.
 */
export const QW = catalogued({
  total: 'quote.doc.total',
  subtotal: 'quote.doc.subtotal',
  discount: 'quote.doc.discount',
  roundOff: 'quote.doc.round_off',
  taxRow: (rate: number, taxable: string) => t('quote.doc.tax_row', { rate, taxable }),
  number: (number: string | null, v: number) =>
    number ? t('quote.doc.number', { number, v }) : t('quote.doc.version', { v }),
  validUntil: (day: string) => t('quote.doc.valid_until', { day }),
  expired: 'quote.doc.expired',
  expiredAsk: (name: string) => t('quote.doc.expired_ask', { name }),
  verified: 'quote.doc.verified',
  notVerified: 'quote.doc.not_verified',
  noRoom: 'quote.doc.whole_home',
  roomTotal: (room: string, total: string) => t('quote.doc.room_total', { room, total }),
  quantity: (q: string, unit: string, rate: string) =>
    t('quote.doc.quantity', { q, unit: unitWords(unit), rate }),
  lineDiscount: (amount: string) => t('quote.doc.line_discount', { amount }),
  options: 'quote.doc.options',
  optionsHelp: 'quote.doc.options_help',
  optionsAdded: 'quote.doc.options_added',
  optionLine: (fee: string, tax: string) => t('quote.doc.option_line', { fee, tax }),
  scope: 'quote.doc.scope',
  deliverables: 'quote.doc.deliverables',
  exclusions: 'quote.doc.exclusions',
  chosen: 'quote.doc.chosen',
  milestones: 'job.hub.milestones',
  milestonesFor: (option: string) => t('quote.doc.milestones_for', { option }),
  stagesDepend: 'quote.doc.stages_depend',
  unstaged: (amount: string) => t('quote.doc.unstaged', { amount }),
  stagesOverAccept: (option: string) =>
    option ? t('quote.doc.stages_over', { option }) : t('quote.doc.stages_over_total'),
  toAgree: (amount: string) => t('quote.doc.to_agree', { amount }),
  agreedTotal: 'job.work.agreed_total',
  agreedParts: (work: string, option: string, fee: string) =>
    t('quote.doc.agreed_parts', { work, option, fee }),
  terms: 'quote.doc.terms',
  paymentTerms: 'quote.doc.payment_terms',
  shoppingEmpty: 'quote.doc.shopping_empty',
  shoppingHelp: 'quote.doc.shopping_help',
  compareTitle: 'quote.compare.title',
  comparePick: 'quote.compare.pick',
  compareNone: 'quote.compare.none',
  compareNotYours: 'quote.compare.not_yours',
  compareFirst: 'quote.compare.first',
  compareMax: 'quote.compare.max',
  noRoomInQuote: 'quote.compare.no_room',
  open: 'quote.compare.open',
  openNamed: (name: string) => t('quote.compare.open_named', { name }),
  acceptedWith: (option: string | null) =>
    option ? t('quote.compare.accepted_with', { option }) : t('job.decision.accepted'),
  optionsExtra: 'quote.compare.options_extra',
  loadFailed: 'quote.compare.load_failed',
});

/** The share and PDF buttons under a sent quote. */
export const SHARE = catalogued({
  copyLink: 'quote.doc.copy_link',
  whatsapp: 'quote.doc.whatsapp',
  pdf: 'quote.doc.pdf',
  makingPdf: 'quote.doc.making_pdf',
  failed: 'job.work.failed',
});
