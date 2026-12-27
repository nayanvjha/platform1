import {
  EstimateLineInput,
  EstimateMilestoneInput,
  LineKind,
  MILESTONES_MAX,
} from './project-record';
import {
  Discount,
  FeeBasis,
  formatInr,
  GstStateCode,
  LineTax,
  MilestoneBasis,
  PricingIssueCode,
  PricingMethod,
  QuotationNumberPrefix,
  TaxRatePercent,
  TaxTreatment,
} from './quotation-engine';
import { z } from './zod';
import { RUPEES_PREFIX } from './smc-format';

/**
 * INT-04: the quotation studio on the job estimate. Behind `quotation_studio` (404 while off).
 * Money is integer paise, worked out by the server from the engine; every figure also comes with a
 * ready `display` string so no client formats money. Records only: Tatva handles no payment.
 */
export const Money = z.object({ paise: z.number().int(), display: z.string() }).strict();
export type Money = z.infer<typeof Money>;

const uuid = z.uuid();
const text = (max: number) => z.string().trim().max(max);
const named = (max: number) => z.string().trim().min(1).max(max);
const GSTIN = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/);

// -- business details -------------------------------------------------------------------------

export const QuoteProfilePut = z
  .object({
    business_name: named(120),
    address: text(400),
    state_code: GstStateCode.nullable(),
    /** When given, its first two digits decide `state_code`. Absent or null: not GST-registered. */
    gstin: GSTIN.nullable(),
    phone: z.string().trim().min(6).max(20).nullable(),
    email: z.email().max(200).nullable(),
    logo_file_id: uuid.nullable(),
    number_prefix: QuotationNumberPrefix,
    default_terms: text(4000),
    payment_instructions: text(1000),
  })
  .strict();
export type QuoteProfilePut = z.infer<typeof QuoteProfilePut>;

export const QuoteProfile = z.object({ profile: QuoteProfilePut.nullable() }).strict();
export type QuoteProfile = z.infer<typeof QuoteProfile>;

// -- rate library -----------------------------------------------------------------------------

const sortOrder = z.number().int().min(0).max(10_000);
const perItem = {
  category: text(60),
  name: named(120),
  description: text(500),
  pricing_method: PricingMethod,
  unit: EstimateLineInput.shape.unit,
  rate_paise: EstimateLineInput.shape.rate_paise,
  tax_treatment: TaxTreatment,
  tax_rate_percent: TaxRatePercent.nullable(),
  material_spec: text(500),
  labour_spec: text(500),
  sort_order: sortOrder,
};

export const RateTypeCreate = z.object({ name: named(60) }).strict();
export type RateTypeCreate = z.infer<typeof RateTypeCreate>;
export const RateRoomCreate = z.object({ project_type_id: uuid, name: named(60) }).strict();
export type RateRoomCreate = z.infer<typeof RateRoomCreate>;
export const RateNodePatch = z
  .object({ name: named(60), sort_order: sortOrder, archived: z.boolean() })
  .partial()
  .strict();
export type RateNodePatch = z.infer<typeof RateNodePatch>;
export const RateItemCreate = z.object({ room_id: uuid, ...perItem }).strict();
export type RateItemCreate = z.infer<typeof RateItemCreate>;
export const RateItemPatch = z
  .object({ ...perItem, archived: z.boolean() })
  .partial()
  .strict();
export type RateItemPatch = z.infer<typeof RateItemPatch>;

export const RateItem = z
  .object({ id: uuid, ...perItem, rate: Money, archived: z.boolean() })
  .strict();
export type RateItem = z.infer<typeof RateItem>;
const node = { id: uuid, name: z.string(), sort_order: sortOrder, archived: z.boolean() };
export const RateLibrary = z
  .object({
    project_types: z.array(
      z
        .object({
          ...node,
          rooms: z.array(z.object({ ...node, items: z.array(RateItem) }).strict()),
        })
        .strict(),
    ),
  })
  .strict();
export type RateLibrary = z.infer<typeof RateLibrary>;

export const RateNodeCreated = z.object({ id: uuid }).strict();
export type RateNodeCreated = z.infer<typeof RateNodeCreated>;

// -- priced draft -----------------------------------------------------------------------------

/**
 * One line of a priced draft. Unknown keys (an amount or total a client sends) are dropped, never
 * read: the server computes every figure.
 */
export const PricedDraftLine = z.object({
  ...EstimateLineInput.omit({ quantity: true }).shape,
  description: text(500).nullable(),
  pricing_method: PricingMethod,
  /** unit: the quantity. area and lump_sum: ignored. */
  quantity: z.number().min(0).max(1_000_000).multipleOf(0.01).nullable(),
  length: z.number().positive().max(100_000).multipleOf(0.01).nullable(),
  width: z.number().positive().max(100_000).multipleOf(0.01).nullable(),
  discount: Discount.nullable(),
  tax_treatment: TaxTreatment,
  tax_rate_percent: TaxRatePercent.nullable(),
});
export type PricedDraftLine = z.infer<typeof PricedDraftLine>;

/** A stage as a share of the total or a fixed amount; the server works out the paise. */
export const PricedMilestone = EstimateMilestoneInput.omit({ agreed_amount_paise: true })
  .extend({ amount: MilestoneBasis })
  .strict()
  .refine((m) => m.amount.basis !== 'percent' || m.amount.percent > 0, {
    message: 'percent_zero',
    path: ['amount'],
  });
export type PricedMilestone = z.infer<typeof PricedMilestone>;

export const PricedDraftBody = z.object({
  lines: z.array(PricedDraftLine).max(300),
  payment_terms: text(2000),
  gst_mode: z.enum(['exclusive', 'inclusive']).nullable(),
  place_of_supply_state_code: GstStateCode.nullable(),
  document_discount: Discount.nullable(),
  round_to_rupee: z.boolean(),
  /** Last day the quote can be accepted; default 30 days from today, at most 90. */
  valid_until: z.iso.date().nullable(),
  /** Absent leaves the draft's stages as they are; an empty list clears them. */
  milestones: z.array(PricedMilestone).max(MILESTONES_MAX).optional(),
});
export type PricedDraftBody = z.infer<typeof PricedDraftBody>;

export const AddLibraryItemsBody = z
  .object({
    items: z
      .array(
        z
          .object({
            item_id: uuid,
            /** Needed for an area item: the server never invents a size. */
            length: z.number().positive().max(100_000).multipleOf(0.01).optional(),
            width: z.number().positive().max(100_000).multipleOf(0.01).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(100),
    room_label: named(60).optional(),
  })
  .strict();
export type AddLibraryItemsBody = z.infer<typeof AddLibraryItemsBody>;

export const FeeOptionsPut = z
  .object({
    options: z
      .array(
        z
          .object({
            title: named(80),
            basis: FeeBasis,
            tax: LineTax,
            scope: text(2000),
            deliverables: text(2000),
            exclusions: text(2000),
          })
          .strict(),
      )
      .max(3),
  })
  .strict();
export type FeeOptionsPut = z.infer<typeof FeeOptionsPut>;

// -- the document -----------------------------------------------------------------------------

export const QuoteIssue = z
  .object({ code: PricingIssueCode, line_id: uuid.nullable(), message: z.string() })
  .strict();
export type QuoteIssue = z.infer<typeof QuoteIssue>;

export const PRICING_ISSUE_TEXT: Readonly<Record<PricingIssueCode, string>> = Object.freeze({
  line_quantity_missing: 'Enter the quantity.',
  line_dimensions_missing: 'Enter the length and width.',
  line_zero_quantity: 'The quantity cannot be zero.',
  line_discount_over_amount: 'The discount is more than the line amount.',
  line_tax_rate_missing: 'Choose the GST rate.',
  document_discount_over_amount: 'The discount is more than the quote.',
  gst_mode_missing: 'Choose whether prices include GST.',
  place_of_supply_missing: 'Choose the state where the work is done.',
  tax_on_unregistered_supplier: 'Add your GSTIN before charging GST.',
});

/** The rule named when a quote with fee options is accepted without one (`$.fee_option_id`). */
export const FEE_OPTION_REQUIRED = 'fee_option_required';

export const QuoteDocument = z
  .object({
    /** Always "Estimate" until accepted. */
    title: z.string(),
    version: z.number().int().min(1),
    status: z.enum(['draft', 'sent', 'accepted', 'declined', 'withdrawn', 'superseded']),
    quote_number: z.string().nullable(),
    sent_on: z.iso.date().nullable(),
    valid_until: z.iso.date().nullable(),
    expired: z.boolean(),
    business: z
      .object({
        business_name: z.string(),
        address: z.string(),
        state_code: z.string().nullable(),
        gstin: z.string().nullable(),
        phone: z.string().nullable(),
        email: z.string().nullable(),
      })
      .strict()
      .nullable(),
    /** Set when the professional's details were erased after sending; the figures remain. */
    business_note: z.string().nullable(),
    /** INT-05: the professional is verified today (Tatva checked them). */
    professional_verified: z.boolean().optional(),
    /**
     * A firm's quote for a client outside Tatva. `sent_on` is then the day it was made
     * final: nothing was sent, and an agreement is only what the firm recorded.
     */
    outside_client: z.literal(true).optional(),
    rooms: z.array(
      z
        .object({
          room: z.string().nullable(),
          lines: z.array(
            z
              .object({
                line_id: uuid,
                /** INT-05: `item` lines make the shopping list. */
                kind: LineKind.optional(),
                label: z.string(),
                description: z.string().nullable(),
                unit: z.string(),
                quantity: z.number(),
                length: z.number().nullable(),
                width: z.number().nullable(),
                rate: Money,
                discount: Money,
                amount: Money,
                tax_treatment: TaxTreatment,
                tax_rate_percent: z.number().nullable(),
              })
              .strict(),
          ),
          total: Money,
        })
        .strict(),
    ),
    totals: z
      .object({
        subtotal: Money,
        discount: Money,
        tax: Money,
        round_off: Money,
        total: Money,
      })
      .strict(),
    tax_rows: z.array(
      z
        .object({
          rate_percent: z.number(),
          taxable: Money,
          cgst: Money.nullable(),
          sgst: Money.nullable(),
          igst: Money.nullable(),
          tax: Money,
        })
        .strict(),
    ),
    fee_options: z.array(
      z
        .object({
          fee_option_id: uuid,
          title: z.string(),
          scope: z.string(),
          deliverables: z.string(),
          exclusions: z.string(),
          fee: Money,
          tax: Money,
          total: Money,
          /** What is agreed if this option is chosen: the quote's total plus this one's. */
          agreed: Money.optional(),
          /** INT-06: each stage's amount if this option is chosen, in the order of `milestones`. */
          stages: z.array(Money).optional(),
        })
        .strict(),
    ),
    /** INT-05: the option chosen with the acceptance. */
    chosen_fee_option_id: uuid.nullable().optional(),
    milestones: z.array(
      z
        .object({
          title: z.string(),
          amount: Money,
          planned_date: z.iso.date().optional(),
          /** Present when the stage is a share of the total. */
          percent: z.number().optional(),
        })
        .strict(),
    ),
    amount_in_words: z.string(),
    payment_terms: z.string(),
    terms: z.string(),
    payment_instructions: z.string(),
    notes: z.array(z.string()),
    issues: z.array(QuoteIssue),
  })
  .strict();
export type QuoteDocument = z.infer<typeof QuoteDocument>;

// -- share links ------------------------------------------------------------------------------

export const QuoteShareCreate = z
  .object({ expires_in_days: z.number().int().min(1).max(90).optional() })
  .strict();
export type QuoteShareCreate = z.infer<typeof QuoteShareCreate>;

export const QuoteShare = z
  .object({
    id: uuid,
    version: z.number().int().min(1),
    expires_at: z.iso.datetime({ offset: false }),
    revoked: z.boolean(),
    view_count: z.number().int().min(0),
  })
  .strict();
export type QuoteShare = z.infer<typeof QuoteShare>;
/** The token is in this response and nowhere else. */
export const QuoteShareCreated = z.object({ share: QuoteShare, token: z.string() }).strict();
export type QuoteShareCreated = z.infer<typeof QuoteShareCreated>;
export const QuoteShareList = z.object({ items: z.array(QuoteShare) }).strict();
export type QuoteShareList = z.infer<typeof QuoteShareList>;

export const QuoteIndicateBody = z.object({ fee_option_id: uuid }).strict();
export type QuoteIndicateBody = z.infer<typeof QuoteIndicateBody>;
export const QuoteIndicated = z
  .object({ fee_option_id: uuid, kind: z.literal('indicated') })
  .strict();
export type QuoteIndicated = z.infer<typeof QuoteIndicated>;

// -- comparison -------------------------------------------------------------------------------

/** How many quotes can be compared at once. */
export const COMPARE_JOBS_MAX = 3;

export const JobQuoteCompareQuery = z.object({ job_ids: z.string().max(200) }).strict();
export type JobQuoteCompareQuery = z.infer<typeof JobQuoteCompareQuery>;

export const JobQuoteCompare = z
  .object({
    jobs: z.array(
      z
        .object({
          job_id: uuid,
          professional_name: z.string(),
          version: z.number().int().min(1),
          valid_until: z.iso.date().nullable(),
          expired: z.boolean(),
          discount: Money,
          tax: Money,
          total: Money,
          fee_options: z.array(z.object({ title: z.string(), total: Money }).strict()),
          /** Against the first quote chosen, in words ("Rs 41,000 lower"); null for the first. */
          difference: z.string().nullable(),
          /**
           * The quote is agreed: `total` and `tax` hold what was agreed, the chosen option's fee
           * included, and `fee_options` is empty. Only for `compare_accepted` clients.
           */
          accepted: z.object({ option: z.string().nullable() }).strict().optional(),
        })
        .strict(),
    ),
    /** One row per room name; an entry is null where that job has no such room. */
    rooms: z.array(
      z
        .object({
          room: z.string().nullable(),
          totals: z.array(Money.nullable()),
          /** As `difference`, for this room; null where either quote has no such room. */
          differences: z.array(z.string().nullable()),
        })
        .strict(),
    ),
  })
  .strict();
export type JobQuoteCompare = z.infer<typeof JobQuoteCompare>;

/** "Rs 41,000 lower": a fact about two totals, never advice. */
export function quoteDifference(paise: number, againstPaise: number): string {
  const d = paise - againstPaise;
  if (d === 0) return 'Same amount';
  const amount = formatInr(Math.abs(d), { symbol: false, decimals: d % 100 !== 0 });
  return `${RUPEES_PREFIX}${amount} ${d < 0 ? 'lower' : 'higher'}`;
}

// -- the professional's quotes (INT-05 FR-5) ---------------------------------------------------

export const ProQuoteStatus = z.enum([
  'draft',
  'sent',
  'accepted',
  'declined',
  'expired',
  'superseded',
]);
export type ProQuoteStatus = z.infer<typeof ProQuoteStatus>;

/** `GET /pro/quotes`: the newest quote of each of the professional's own jobs. */
export const ProQuote = z
  .object({
    job_id: uuid,
    job_title: z.string(),
    client_name: z.string(),
    version: z.number().int().min(1),
    quote_number: z.string().nullable(),
    status: ProQuoteStatus,
    total: Money,
    valid_until: z.iso.date().nullable(),
    /** Opens of the share links; nobody is identified. */
    view_count: z.number().int().min(0),
    last_viewed_at: z.iso.datetime({ offset: false }).nullable(),
    /** The option last indicated through a link. It is not an acceptance. */
    indicated_option: z.string().nullable(),
    decline_reason: z.string().nullable(),
    /** INT-05: fee options beside this total, which leaves them out. Only for `quote_fees` clients. */
    fee_options: z.number().int().min(1).optional(),
  })
  .strict();
export type ProQuote = z.infer<typeof ProQuote>;
export const ProQuoteList = z
  .object({
    items: z.array(ProQuote).max(100),
    /** Open jobs that have no quote yet, so one can be started. */
    to_start: z
      .array(z.object({ job_id: uuid, job_title: z.string(), client_name: z.string() }).strict())
      .max(100),
  })
  .strict();
export type ProQuoteList = z.infer<typeof ProQuoteList>;

// -- the PDF (FR-10) --------------------------------------------------------------------------

export const ESTIMATE_EXPORT_JOB = 'estimate-export';
export const ESTIMATE_EXPORT_ATTEMPTS = 3;
export interface EstimateExportData {
  export_id: string;
}

export const EstimateExport = z
  .object({
    id: uuid,
    version: z.number().int().min(1),
    status: z.enum(['queued', 'rendering', 'ready', 'failed']),
    page_count: z.number().int().min(0).nullable(),
    byte_size: z.number().int().min(0).nullable(),
    error_code: z.enum(['render', 'gone', 'stuck']).nullable(),
    file_name: z.string(),
    /** A short-lived signed link, present once ready. */
    url: z.string().nullable(),
    url_expires_at: z.iso.datetime().nullable(),
  })
  .strict();
export type EstimateExport = z.infer<typeof EstimateExport>;
