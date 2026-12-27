import {
  GST_RATES_VALIDATED,
  priceQuotation,
  quotationNumber,
  financialYear,
  FEE_OPTION_REQUIRED,
  stateCodeFromGstin,
  type Discount,
  type GstContext,
  type PricedDraftLine,
  type PricingMethod,
  type QuotationPricing,
  type QuotationPricingInput,
  type TaxTreatment,
} from '@tatva/contracts';
import { sql, type SQL } from 'drizzle-orm';
import { ApiError } from '../../common/errors/api-error';
import { optionsTooSmall } from '../project-record/project-milestones.store';

/**
 * INT-04: the pricing side of the job estimate. Plain functions over one transaction, so the
 * project record's send and accept can call them without a second quotation store.
 */
export interface Runner {
  execute(query: SQL): PromiseLike<unknown>;
}

export const rowsOf = async <T>(run: Runner, query: SQL) => (await run.execute(query)) as T[];

/** Today in India, the calendar a quote's dates and its financial year follow. */
export const todayIst = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);

export const addDays = (isoDate: string, days: number) =>
  new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export interface ProfileRow {
  business_name: string;
  address: string;
  state_code: string | null;
  gstin: string | null;
  phone: string | null;
  email: string | null;
  logo_file_id: string | null;
  number_prefix: string;
  default_terms: string;
  payment_instructions: string;
}

/** Whose quote it is: a professional's, or a firm's for a client outside Tatva. */
export interface QuoteOwner {
  professional_id: string | null;
  firm_id?: string | null;
}

export async function loadProfileRow(run: Runner, owner: QuoteOwner): Promise<ProfileRow | null> {
  const [row] = await rowsOf<ProfileRow>(
    run,
    owner.firm_id
      ? sql`SELECT business_name, address, state_code, gstin, phone, email, NULL AS logo_file_id,
                   number_prefix, default_terms, payment_instructions
              FROM firms WHERE id = ${owner.firm_id}`
      : sql`SELECT business_name, address, state_code, gstin, phone, email, logo_file_id,
                   number_prefix, default_terms, payment_instructions
              FROM pro_quote_profiles WHERE professional_id = ${owner.professional_id}`,
  );
  return row ?? null;
}

/** Quantities the engine takes for a line a client sent. */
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

/** Lines that cannot even be stored as a draft; everything else is reported and blocks sending. */
const UNSTORABLE = new Set([
  'line_quantity_missing',
  'line_dimensions_missing',
  'line_zero_quantity',
]);

export function assertStorable(
  lines: readonly (PricedDraftLine & { line_key: string })[],
  pricing: QuotationPricing,
): void {
  const issues: { path: string; rule: string }[] = pricing.issues
    .filter((i) => UNSTORABLE.has(i.code))
    .map((i) => ({ path: `$.lines.${i.line_key}`, rule: i.code }));
  for (const l of lines) {
    const path = `$.lines.${l.line_key}`;
    if (l.pricing_method === 'area' && l.unit !== 'sq_ft' && l.unit !== 'sq_m')
      issues.push({ path, rule: 'area_unit' });
    if (l.pricing_method === 'lump_sum' && l.unit !== 'lot')
      issues.push({ path, rule: 'lump_sum_unit' });
    if (l.tax_rate_percent !== null) {
      if (l.tax_treatment !== 'taxable') issues.push({ path, rule: 'tax_rate_on_untaxed' });
      else if (!GST_RATES_VALIDATED.includes(l.tax_rate_percent))
        issues.push({ path, rule: 'gst_rate_not_allowed' });
    }
  }
  if (issues.length > 0) throw new ApiError('VALIDATION_FAILED', { issues });
}

export interface StoredHeader {
  status: string;
  pricing_version: number | null;
  gst_mode: 'exclusive' | 'inclusive' | null;
  supplier_state_code: string | null;
  place_of_supply_state_code: string | null;
  document_discount: Discount | null;
  round_to_rupee: boolean;
}

export interface StoredLine {
  line_key: string;
  room: string | null;
  label: string;
  description: string | null;
  kind: 'item' | 'labour' | 'material' | 'service' | 'other';
  unit: string;
  quantity: string;
  rate_paise: string;
  amount_paise: string;
  pricing_method: PricingMethod | null;
  length: string | null;
  width: string | null;
  discount: Discount | null;
  discount_paise: string;
  tax_treatment: TaxTreatment | null;
  tax_rate_percent: string | null;
}

export const storedLines = (run: Runner, projectId: string, version: number) =>
  rowsOf<StoredLine>(
    run,
    sql`SELECT line_key, room, kind, label, description, unit, quantity, rate_paise, amount_paise,
               pricing_method, length, width, discount, discount_paise, tax_treatment,
               tax_rate_percent
          FROM project_estimate_lines
         WHERE project_id = ${projectId} AND version = ${version} ORDER BY line_no`,
  );

export const gstOf = (h: StoredHeader): GstContext => ({
  mode: h.gst_mode,
  supplier_state_code: h.supplier_state_code,
  place_of_supply_state_code: h.place_of_supply_state_code,
});

/** The engine's answer for a stored priced version: the same inputs, so the same paise. */
export function priceStored(h: StoredHeader, lines: readonly StoredLine[]): QuotationPricing {
  const num = (v: string | null) => (v === null ? null : Number(v));
  return priceQuotation({
    lines: lines.map((l) => ({
      key: l.line_key,
      room: l.room,
      method: l.pricing_method ?? 'unit',
      quantity: Number(l.quantity),
      length: num(l.length),
      width: num(l.width),
      rate_paise: Number(l.rate_paise),
      discount: l.discount,
      tax: {
        treatment: l.tax_treatment ?? 'non_taxable',
        rate_percent: num(l.tax_rate_percent),
      },
    })),
    document_discount: h.document_discount,
    gst: gstOf(h),
    round_to_rupee: h.round_to_rupee,
  });
}

export const storedHeader = async (run: Runner, projectId: string, version: number) =>
  (
    await rowsOf<StoredHeader>(
      run,
      sql`SELECT status, pricing_version, gst_mode, supplier_state_code, place_of_supply_state_code,
                 document_discount, round_to_rupee
            FROM project_estimates WHERE project_id = ${projectId} AND version = ${version}`,
    )
  )[0] ?? null;

/**
 * FR-6, FR-7: called inside the send transaction, while the version is still a draft, and only
 * while the switch is on. A plain estimate changes nothing. The counter row is locked until commit, so numbers
 * are distinct and in order, and a send that rolls back gives its number back.
 */
export async function stampPricedSend(
  run: Runner,
  owner: QuoteOwner,
  projectId: string,
  version: number,
): Promise<void> {
  const header = await storedHeader(run, projectId, version);
  if (!header) return;
  const tooSmall = await optionsTooSmall(run, projectId, version);
  if (tooSmall.length > 0)
    throw new ApiError('PROJECT_STATE', { reason: 'stages_over_option', options: tooSmall });
  if (header.pricing_version === null) return;
  const profile = await loadProfileRow(run, owner);
  if (!profile) throw new ApiError('PROJECT_STATE', { reason: 'business_details' });
  // Registration may have changed since the draft was priced: the draft must be priced again.
  if (stateCodeFromGstin(profile.gstin) !== header.supplier_state_code)
    throw new ApiError('PROJECT_STATE', { reason: 'business_details_changed' });
  const { issues } = priceStored(header, await storedLines(run, projectId, version));
  // PROJECT_STATE: installed apps read an unknown incomplete reason as "empty".
  if (issues.length > 0) throw new ApiError('PROJECT_STATE', { reason: 'pricing', issues });
  const today = todayIst();
  const fy = financialYear(today);
  const [counter] = await rowsOf<{ last_seq: number }>(
    run,
    owner.firm_id
      ? sql`INSERT INTO firm_quote_counters (firm_id, financial_year, last_seq)
            VALUES (${owner.firm_id}, ${fy}, 1)
            ON CONFLICT (firm_id, financial_year)
              DO UPDATE SET last_seq = firm_quote_counters.last_seq + 1
            RETURNING last_seq`
      : sql`INSERT INTO pro_quote_counters (professional_id, financial_year, last_seq)
            VALUES (${owner.professional_id}, ${fy}, 1)
            ON CONFLICT (professional_id, financial_year)
              DO UPDATE SET last_seq = pro_quote_counters.last_seq + 1
            RETURNING last_seq`,
  );
  const snapshot = {
    business_name: profile.business_name,
    address: profile.address,
    state_code: profile.state_code,
    gstin: profile.gstin,
    phone: profile.phone,
    email: profile.email,
    terms: profile.default_terms,
    payment_instructions: profile.payment_instructions,
    // Printed on the PDF as it was at send; never part of the document the clients read.
    logo_file_id: profile.logo_file_id,
  };
  await run.execute(sql`
    UPDATE project_estimates
       SET quote_number = ${quotationNumber(profile.number_prefix, fy, Number(counter!.last_seq))},
           valid_until = CASE WHEN valid_until >= ${today}::date THEN valid_until
                              ELSE ${addDays(today, 30)}::date END,
           business_snapshot = ${JSON.stringify(snapshot)}::jsonb
     WHERE project_id = ${projectId} AND version = ${version} AND status = 'draft'`);
}

/** FR-7: a quote past its last day cannot be accepted until a new version is sent. */
export async function assertNotExpired(
  run: Runner,
  projectId: string,
  version: number,
): Promise<void> {
  const [row] = await rowsOf<{ expired: boolean | null }>(
    run,
    sql`SELECT valid_until < ${todayIst()}::date AS expired
          FROM project_estimates WHERE project_id = ${projectId} AND version = ${version}`,
  );
  if (row?.expired) throw new ApiError('ESTIMATE_STALE', { reason: 'expired' });
}

/** INT-06: the option decides the agreed amount, so a quote with options is never accepted without one. */
export async function assertFeeOptionChosen(
  run: Runner,
  projectId: string,
  version: number,
): Promise<void> {
  const options = await rowsOf(
    run,
    sql`SELECT 1 FROM project_estimate_fee_options
         WHERE project_id = ${projectId} AND version = ${version} LIMIT 1`,
  );
  if (options.length > 0)
    throw new ApiError('VALIDATION_FAILED', {
      issues: [{ path: '$.fee_option_id', rule: FEE_OPTION_REQUIRED }],
    });
}

/** FR-5: the signed-in homeowner's chosen fee alternative, recorded with the acceptance. */
export async function recordAcceptedFee(
  run: Runner,
  projectId: string,
  version: number,
  optionKey: string,
  userId: string,
): Promise<{ id: string; title: string; total_paise: number }> {
  const written = await rowsOf(
    run,
    sql`INSERT INTO project_estimate_fee_choices (project_id, version, option_key, by_user_id, kind)
        SELECT project_id, version, option_key, ${userId}, 'accepted'
          FROM project_estimate_fee_options
         WHERE project_id = ${projectId} AND version = ${version} AND option_key = ${optionKey}
        RETURNING id`,
  );
  if (written.length === 0) {
    throw new ApiError('VALIDATION_FAILED', {
      issues: [{ path: '$.fee_option_id', rule: 'unknown_fee_option' }],
    });
  }
  const [option] = await rowsOf<{ title: string; total_paise: string }>(
    run,
    sql`SELECT title, total_paise FROM project_estimate_fee_options
         WHERE project_id = ${projectId} AND version = ${version} AND option_key = ${optionKey}`,
  );
  return { id: optionKey, title: option!.title, total_paise: Number(option!.total_paise) };
}

/** A new draft made from a priced version keeps its pricing, never its number or validity. */
export async function copyPricing(
  run: Runner,
  projectId: string,
  from: number,
  to: number,
): Promise<void> {
  await run.execute(sql`
    UPDATE project_estimates n
       SET pricing_version = o.pricing_version, supplier_state_code = o.supplier_state_code,
           place_of_supply_state_code = o.place_of_supply_state_code,
           document_discount = o.document_discount, discount_paise = o.discount_paise,
           round_to_rupee = o.round_to_rupee, round_off_paise = o.round_off_paise,
           cgst_paise = o.cgst_paise, sgst_paise = o.sgst_paise, igst_paise = o.igst_paise
      FROM project_estimates o
     WHERE n.project_id = ${projectId} AND n.version = ${to}
       AND o.project_id = ${projectId} AND o.version = ${from} AND o.pricing_version IS NOT NULL`);
  await run.execute(sql`
    UPDATE project_estimate_lines n
       SET pricing_method = o.pricing_method, length = o.length, width = o.width,
           discount = o.discount, discount_paise = o.discount_paise,
           tax_treatment = o.tax_treatment, tax_rate_percent = o.tax_rate_percent,
           description = o.description, rate_item_id = o.rate_item_id
      FROM project_estimate_lines o
     WHERE n.project_id = ${projectId} AND n.version = ${to}
       AND o.project_id = ${projectId} AND o.version = ${from} AND o.line_key = n.line_key`);
  await run.execute(sql`
    INSERT INTO project_estimate_fee_options
      (project_id, version, seq, title, method, basis, tax, scope, deliverables, exclusions,
       fee_paise, tax_paise, total_paise)
    SELECT project_id, ${to}, seq, title, method, basis, tax, scope, deliverables, exclusions,
           fee_paise, tax_paise, total_paise
      FROM project_estimate_fee_options WHERE project_id = ${projectId} AND version = ${from}`);
}
