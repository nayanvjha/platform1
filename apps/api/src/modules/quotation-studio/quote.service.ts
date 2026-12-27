import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  amountInWords,
  CLIENT_FEATURE,
  PRICING_ISSUE_TEXT,
  priceFeeOption,
  priceQuotation,
  pricingInput,
  quoteDifference,
  stateCodeFromGstin,
  type AddLibraryItemsBody,
  type FeeOptionsPut,
  type LineTax,
  type PricedDraftBody,
  type PricedDraftLine,
  type QuotationPricing,
  type JobQuoteCompare,
  type ProQuoteList,
  type QuoteDocument,
  type QuoteDraft,
  type QuoteIndicated,
  type QuoteShare,
  type QuoteShareCreate,
  type QuoteShareCreated,
  type QuoteShareList,
  ESTIMATE_EXPORT_ATTEMPTS,
  ESTIMATE_EXPORT_JOB,
  type EstimateExport,
  type EstimateExportData,
} from '@tatva/contracts';
import { isVerifiedNow, screenText } from '@tatva/core';
import { blockedBetweenSql, type DbHandle } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import type { Queue } from 'bullmq';
import { sql, type SQL } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { clientHasFeature } from '../../common/request-context';
import { DB, EXPORT_JOBS, STORAGE } from '../../infra/infra.module';
import {
  confirmedAmounts,
  confirmedStages,
  withConfirmed,
  resolveDraftMilestones,
  stageAmounts,
  writePricedMilestones,
} from '../project-record/project-milestones.store';
import { DAY_S, ProjectRecordService } from '../project-record/project-record.service';
import { AGREED_TOTAL, homeownerNameOf } from '../project-record/project-record.views';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { money } from './library.service';
import {
  addDays,
  assertStorable,
  gstOf,
  loadProfileRow,
  priceStored,
  storedHeader,
  storedLines,
  todayIst,
  type Runner,
  type StoredLine,
} from './priced';

type Tx = Parameters<Parameters<DbHandle['db']['transaction']>[0]>[0];

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const iso = (v: string | Date) => new Date(v).toISOString().replace(/\.\d{3}Z$/, '.000Z');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIVE_SHARES_MAX = 10;
const INDICATIONS_PER_LINK = 20;

const issue = (path: string, rule: string) =>
  new ApiError('VALIDATION_FAILED', { issues: [{ path, rule }] });

function screen(...texts: (string | null | undefined)[]) {
  for (const t of texts) if (t && screenText(t) !== null) throw new ApiError('BLOCKED_TEXT');
}

interface Snapshot {
  business_name: string;
  address: string;
  state_code: string | null;
  gstin: string | null;
  phone: string | null;
  email: string | null;
  terms: string;
  payment_instructions: string;
}

interface VersionRow {
  version: number;
  status: QuoteDocument['status'];
  professional_id: string;
  payment_terms: string;
  subtotal_paise: string;
  gst_paise: string | null;
  total_paise: string;
  discount_paise: string;
  round_off_paise: string;
  pricing_version: number | null;
  quote_number: string | null;
  sent_on: string | null;
  valid_until: string | null;
  business_snapshot: Snapshot | null;
  professional_name: string;
  professional_removed: boolean | null;
  verification_status: string | null;
}

/**
 * INT-04: priced drafts, fee alternatives, the quote document, share links and comparison, all on
 * the job's one estimate (`project_estimates`). The server works out every figure.
 */
@Injectable()
export class QuoteService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly projects: ProjectRecordService,
    private readonly flags: FeatureFlagsService,
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(EXPORT_JOBS) private readonly jobs: Queue,
  ) {}

  private async assertOn(): Promise<void> {
    await this.projects.assertOn();
    await this.flags.assertOn('quotation_studio');
  }

  private async rows<T>(run: Runner, query: SQL): Promise<T[]> {
    return (await run.execute(query)) as T[];
  }

  private async writableJob(tx: Tx, actor: UserActor, id: string) {
    const { row } = await this.projects.project(tx, actor, id, {
      seat: 'professional',
      lock: true,
    });
    this.projects.assertWritable(row);
    return row;
  }

  // -- the priced draft -----------------------------------------------------------------------

  async putPricedDraft(
    actor: UserActor,
    id: string,
    body: PricedDraftBody,
  ): Promise<QuoteDocument> {
    await this.assertOn();
    return this.db.db.transaction(async (tx) => {
      const row = await this.writableJob(tx, actor, id);
      const version = await this.projects.ensureDraft(tx, row.id);
      await this.writePriced(tx, row, version, body);
      return this.document(tx, row.id, version);
    });
  }

  private async writePriced(
    tx: Tx,
    row: { id: string; professional_id: string },
    version: number,
    body: PricedDraftBody,
  ): Promise<void> {
    screen(body.payment_terms);
    for (const l of body.lines)
      screen(l.label, l.room, l.description, l.spec?.note, l.spec?.finish);
    const today = todayIst();
    if (body.valid_until !== null) {
      if (body.valid_until < today || body.valid_until > addDays(today, 90))
        throw issue('$.valid_until', 'out_of_range');
    }
    const profile = await loadProfileRow(tx, row.professional_id);
    const lines = body.lines.map((l) => ({ ...l, line_key: l.line_key ?? randomUUID() }));
    const gst = {
      mode: body.gst_mode,
      supplier_state_code: stateCodeFromGstin(profile?.gstin),
      place_of_supply_state_code: body.place_of_supply_state_code,
    };
    const pricing = priceQuotation(
      pricingInput(lines, body.document_discount, gst, body.round_to_rupee),
    );
    assertStorable(lines, pricing);
    const priced = new Map(pricing.lines.map((l) => [l.key, l]));
    await this.projects.writeLines(
      tx,
      row.id,
      version,
      lines.map((l) => ({
        line_key: l.line_key,
        room: l.room,
        kind: l.kind,
        label: l.label,
        quantity: priced.get(l.line_key)!.quantity,
        unit: l.unit,
        rate_paise: l.rate_paise,
        spec: l.spec,
        source: l.source,
      })),
      { payment_terms: body.payment_terms, gst_mode: body.gst_mode, gst_rate_percent: null },
    );
    await this.writeStudioColumns(tx, row.id, version, lines, pricing);
    const tax = body.gst_mode === null ? null : pricing.tax_paise;
    const split = pricing.supply === 'unknown' || pricing.supply === 'not_registered';
    // Kept so that subtotal + GST (+ round-off) reads true on the older screens too.
    const subtotal =
      pricing.total_paise -
      pricing.round_off_paise -
      (body.gst_mode === 'exclusive' ? pricing.tax_paise : 0);
    await tx.execute(sql`
      UPDATE project_estimates
         SET pricing_version = 1, supplier_state_code = ${gst.supplier_state_code},
             place_of_supply_state_code = ${gst.place_of_supply_state_code},
             document_discount = ${body.document_discount ? JSON.stringify(body.document_discount) : null}::jsonb,
             discount_paise = ${pricing.line_discount_paise + pricing.document_discount_paise},
             round_to_rupee = ${body.round_to_rupee}, round_off_paise = ${pricing.round_off_paise},
             cgst_paise = ${split ? null : pricing.cgst_paise},
             sgst_paise = ${split ? null : pricing.sgst_paise},
             igst_paise = ${split ? null : pricing.igst_paise},
             valid_until = ${body.valid_until ?? addDays(today, 30)}::date,
             subtotal_paise = ${subtotal}, gst_paise = ${tax}, total_paise = ${pricing.total_paise}
       WHERE project_id = ${row.id} AND version = ${version} AND status = 'draft'`);
    if (body.milestones === undefined) await resolveDraftMilestones(tx, row.id, version);
    else await writePricedMilestones(tx, row.id, version, body.milestones, pricing.total_paise);
    await this.repriceFees(tx, row.id, version);
  }

  private async writeStudioColumns(
    tx: Tx,
    projectId: string,
    version: number,
    lines: readonly (PricedDraftLine & { line_key: string; rate_item_id?: string | null })[],
    pricing: QuotationPricing,
  ): Promise<void> {
    if (lines.length === 0) return;
    const priced = new Map(pricing.lines.map((l) => [l.key, l]));
    const records = lines.map((l) => ({
      line_key: l.line_key,
      pricing_method: l.pricing_method,
      length: l.pricing_method === 'area' ? l.length : null,
      width: l.pricing_method === 'area' ? l.width : null,
      discount: l.discount,
      discount_paise: priced.get(l.line_key)!.line_discount_paise,
      tax_treatment: l.tax_treatment,
      tax_rate_percent: l.tax_rate_percent,
      description: l.description,
      rate_item_id: l.rate_item_id ?? null,
    }));
    await tx.execute(sql`
      UPDATE project_estimate_lines e
         SET pricing_method = x.pricing_method, length = x.length, width = x.width,
             discount = x.discount, discount_paise = x.discount_paise,
             tax_treatment = x.tax_treatment, tax_rate_percent = x.tax_rate_percent,
             description = x.description, rate_item_id = x.rate_item_id
        FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb) AS x(
               line_key uuid, pricing_method text, length numeric, width numeric, discount jsonb,
               discount_paise bigint, tax_treatment text, tax_rate_percent numeric,
               description text, rate_item_id uuid)
       WHERE e.project_id = ${projectId} AND e.version = ${version} AND e.line_key = x.line_key`);
  }

  /** The draft's lines as a priced body, so library items are added by the same path. */
  private async draftBody(tx: Tx, projectId: string, version: number) {
    const [h] = await this.rows<
      Parameters<typeof gstOf>[0] & { payment_terms: string; valid_until: string | null }
    >(
      tx,
      sql`SELECT status, pricing_version, gst_mode, supplier_state_code, place_of_supply_state_code,
                 document_discount, round_to_rupee, payment_terms, valid_until::text AS valid_until
            FROM project_estimates WHERE project_id = ${projectId} AND version = ${version}`,
    );
    const stored = await this.rows<
      StoredLine & {
        kind: PricedDraftLine['kind'];
        spec: PricedDraftLine['spec'];
        source: PricedDraftLine['source'];
        rate_item_id: string | null;
      }
    >(
      tx,
      sql`SELECT line_key, room, kind, label, description, unit, quantity, rate_paise, amount_paise,
                 spec, source, pricing_method, length, width, discount, discount_paise,
                 tax_treatment, tax_rate_percent, rate_item_id
            FROM project_estimate_lines
           WHERE project_id = ${projectId} AND version = ${version} ORDER BY line_no`,
    );
    const lines = stored.map((l) => ({
      line_key: l.line_key,
      room: l.room,
      kind: l.kind,
      label: l.label,
      unit: l.unit as PricedDraftLine['unit'],
      rate_paise: Number(l.rate_paise),
      spec: l.spec,
      source: l.source,
      description: l.description,
      pricing_method: l.pricing_method ?? ('unit' as const),
      quantity: Number(l.quantity),
      length: l.length === null ? null : Number(l.length),
      width: l.width === null ? null : Number(l.width),
      discount: l.discount,
      tax_treatment: l.tax_treatment ?? ('taxable' as const),
      tax_rate_percent: l.tax_rate_percent === null ? null : Number(l.tax_rate_percent),
      rate_item_id: l.rate_item_id,
    }));
    const today = todayIst();
    return {
      lines,
      payment_terms: h!.payment_terms,
      gst_mode: h!.gst_mode,
      place_of_supply_state_code: h!.place_of_supply_state_code,
      document_discount: h!.document_discount,
      round_to_rupee: h!.round_to_rupee,
      valid_until: h!.valid_until !== null && h!.valid_until >= today ? h!.valid_until : null,
    };
  }

  /**
   * INT-05 FR-3: what the builder opens with: the stored draft, or the newest version ready to be
   * revised, or a blank one. A read: no draft is made until the professional saves.
   */
  async readDraft(actor: UserActor, id: string): Promise<QuoteDraft> {
    await this.assertOn();
    return this.db.db.transaction(async (tx) => {
      const { row } = await this.projects.project(tx, actor, id, { seat: 'professional' });
      const versions = await this.rows<{ version: number; status: string }>(
        tx,
        sql`SELECT version, status FROM project_estimates WHERE project_id = ${row.id}
             ORDER BY version DESC`,
      );
      const draft = versions.find((v) => v.status === 'draft');
      const base =
        draft ?? versions.find((v) => ['sent', 'accepted', 'declined'].includes(v.status));
      const profile = await loadProfileRow(tx, row.professional_id);
      const version = draft?.version ?? (versions[0]?.version ?? 0) + 1;
      const stored = base ? await this.draftBody(tx, row.id, base.version) : null;
      const stages = base
        ? await this.rows<{
            milestone_key: string;
            title: string;
            planned_date: string;
            agreed_condition: string | null;
            basis: string | null;
            percent: string | null;
            amount_paise: string | null;
          }>(
            tx,
            sql`SELECT milestone_key, title, planned_date::text AS planned_date, agreed_condition,
                       basis, percent, agreed_amount_paise AS amount_paise
                  FROM project_estimate_milestones
                 WHERE project_id = ${row.id} AND version = ${base.version} ORDER BY seq`,
          )
        : [];
      // A confirmed stage opens at its agreed amount, never as a share of the new total.
      const confirmed = await confirmedAmounts(tx, row.id);
      const fixed = await confirmedStages(tx, row.id);
      const fees = base
        ? await this.rows<QuoteDraft['fee_options'][number]>(
            tx,
            sql`SELECT title, basis, tax, scope, deliverables, exclusions
                  FROM project_estimate_fee_options
                 WHERE project_id = ${row.id} AND version = ${base.version} ORDER BY seq`,
          )
        : [];
      return {
        job_id: row.id,
        job_title: row.title,
        client_name: homeownerNameOf(row).name.trim().split(/\s+/)[0] || 'Client',
        version,
        saved: draft !== undefined,
        needs_reason: version >= 2,
        business_ready: profile !== null,
        gst_registered: stateCodeFromGstin(profile?.gstin) !== null,
        body: {
          payment_terms: stored?.payment_terms ?? '',
          // Prices are written before GST unless the professional says otherwise.
          gst_mode: stored?.gst_mode ?? 'exclusive',
          place_of_supply_state_code: stored?.place_of_supply_state_code ?? null,
          document_discount: stored?.document_discount ?? null,
          round_to_rupee: stored?.round_to_rupee ?? true,
          valid_until: stored?.valid_until ?? addDays(todayIst(), 30),
          lines: (stored?.lines ?? []).map(({ rate_item_id: _item, ...l }) => ({
            ...l,
            quantity: l.pricing_method === 'unit' ? l.quantity : null,
          })),
          milestones: withConfirmed(stages, fixed, (c) => ({
            ...c,
            basis: 'fixed',
            percent: null,
          })).map((m) => ({
            milestone_key: m.milestone_key,
            title: m.title,
            planned_date: m.planned_date,
            ...(m.agreed_condition ? { agreed_condition: m.agreed_condition } : {}),
            amount:
              m.basis === 'percent' && !confirmed.has(m.milestone_key)
                ? { basis: 'percent' as const, percent: Number(m.percent) }
                : {
                    basis: 'fixed' as const,
                    amount_paise: confirmed.get(m.milestone_key) ?? Number(m.amount_paise ?? 0),
                  },
          })),
        },
        fee_options: fees,
        ...(clientHasFeature(CLIENT_FEATURE.confirmedStages)
          ? { confirmed_stages: fixed.map((c) => c.milestone_key) }
          : {}),
        // A stored draft without a confirmed stage is not what is shown here: with no document the
        // builder stores what it shows before it sends, so the stage is really back.
        document:
          draft && fixed.every((c) => stages.some((m) => m.milestone_key === c.milestone_key))
            ? await this.document(tx, row.id, draft.version)
            : null,
      };
    });
  }

  /** FR-4: rate, unit, method and tax copied from the professional's own items. */
  async addLibraryItems(
    actor: UserActor,
    id: string,
    body: AddLibraryItemsBody,
  ): Promise<QuoteDocument> {
    await this.assertOn();
    return this.db.db.transaction(async (tx) => {
      const row = await this.writableJob(tx, actor, id);
      const version = await this.projects.ensureDraft(tx, row.id);
      const items = await this.rows<{
        id: string;
        name: string;
        description: string;
        room: string;
        pricing_method: PricedDraftLine['pricing_method'];
        unit: PricedDraftLine['unit'];
        rate_paise: string;
        tax_treatment: PricedDraftLine['tax_treatment'];
        tax_rate_percent: string | null;
      }>(
        tx,
        sql`SELECT i.id, i.name, i.description, r.name AS room, i.pricing_method, i.unit,
                   i.rate_paise, i.tax_treatment, i.tax_rate_percent
              FROM pro_rate_items i JOIN pro_rate_rooms r ON r.id = i.room_id
             WHERE i.professional_id = ${row.professional_id} AND i.archived_at IS NULL
               AND i.id = ANY (string_to_array(${body.items.map((i) => i.item_id).join(',')}, ',')::uuid[])`,
      );
      const byId = new Map(items.map((i) => [i.id, i]));
      const draft = await this.draftBody(tx, row.id, version);
      const added = body.items.map((chosen, n) => {
        const item = byId.get(chosen.item_id);
        if (!item) throw new ApiError('NOT_FOUND');
        const area = item.pricing_method === 'area';
        if (area && (chosen.length === undefined || chosen.width === undefined))
          throw issue(`$.items.${n}`, 'line_dimensions_missing');
        return {
          line_key: randomUUID(),
          room: body.room_label ?? item.room,
          kind: 'item' as const,
          label: item.name,
          unit: item.unit,
          rate_paise: Number(item.rate_paise),
          spec: null,
          source: null,
          description: item.description || null,
          pricing_method: item.pricing_method,
          quantity: item.pricing_method === 'unit' ? 1 : null,
          length: area ? chosen.length! : null,
          width: area ? chosen.width! : null,
          discount: null,
          tax_treatment: item.tax_treatment,
          tax_rate_percent: item.tax_rate_percent === null ? null : Number(item.tax_rate_percent),
          rate_item_id: item.id,
        };
      });
      await this.writePriced(tx, row, version, { ...draft, lines: [...draft.lines, ...added] });
      return this.document(tx, row.id, version);
    });
  }

  // -- fee alternatives -----------------------------------------------------------------------

  async putFeeOptions(actor: UserActor, id: string, body: FeeOptionsPut): Promise<QuoteDocument> {
    await this.assertOn();
    return this.db.db.transaction(async (tx) => {
      const row = await this.writableJob(tx, actor, id);
      const version = await this.projects.ensureDraft(tx, row.id);
      for (const o of body.options) screen(o.title, o.scope, o.deliverables, o.exclusions);
      await tx.execute(sql`
        DELETE FROM project_estimate_fee_options
         WHERE project_id = ${row.id} AND version = ${version}`);
      for (const [i, o] of body.options.entries()) {
        await tx.execute(sql`
          INSERT INTO project_estimate_fee_options (project_id, version, seq, title, method, basis,
                      tax, scope, deliverables, exclusions, fee_paise, tax_paise, total_paise)
          VALUES (${row.id}, ${version}, ${i + 1}, ${o.title}, ${o.basis.method},
                  ${JSON.stringify(o.basis)}::jsonb, ${JSON.stringify(o.tax)}::jsonb, ${o.scope},
                  ${o.deliverables}, ${o.exclusions}, 0, 0, 0)`);
      }
      await this.repriceFees(tx, row.id, version);
      return this.document(tx, row.id, version);
    });
  }

  /**
   * Fees follow the quote's own GST context, so they are worked out again whenever it changes. A
   * rounding to the rupee is part of the fee, so the fee is never more than its total.
   */
  private async repriceFees(tx: Tx, projectId: string, version: number): Promise<void> {
    const header = (await storedHeader(tx, projectId, version))!;
    const options = await this.rows<{ seq: number; basis: never; tax: LineTax }>(
      tx,
      sql`SELECT seq, basis, tax FROM project_estimate_fee_options
           WHERE project_id = ${projectId} AND version = ${version} ORDER BY seq`,
    );
    for (const o of options) {
      const p = priceFeeOption(o.basis, o.tax, gstOf(header), header.round_to_rupee);
      await tx.execute(sql`
        UPDATE project_estimate_fee_options
           SET fee_paise = ${p.total_paise - (header.gst_mode === 'exclusive' ? p.tax_paise : 0)},
               tax_paise = ${p.tax_paise}, total_paise = ${p.total_paise}
         WHERE project_id = ${projectId} AND version = ${version} AND seq = ${o.seq}`);
    }
  }

  // -- the document ---------------------------------------------------------------------------

  async read(actor: UserActor, id: string, version: number): Promise<QuoteDocument> {
    await this.assertOn();
    const { row, side } = await this.projects.project(this.db.db, actor, id);
    const doc = await this.document(this.db.db, row.id, version);
    if (side === 'homeowner' && doc.status === 'draft') throw new ApiError('NOT_FOUND');
    if (side === 'homeowner' && doc.status === 'sent') await this.projects.tellViewed(row, version);
    return side === 'homeowner' ? { ...doc, issues: [] } : doc;
  }

  private async document(run: Runner, projectId: string, version: number): Promise<QuoteDocument> {
    const [v] = await this.rows<VersionRow>(
      run,
      sql`SELECT e.version, e.status, p.professional_id, e.payment_terms, e.subtotal_paise,
                 e.gst_paise, e.total_paise, e.discount_paise, e.round_off_paise,
                 e.pricing_version, e.quote_number,
                 (e.sent_at AT TIME ZONE 'Asia/Kolkata')::date::text AS sent_on,
                 e.valid_until::text AS valid_until, e.business_snapshot,
                 coalesce(p.professional_name, pr.display_name, '') AS professional_name,
                 pr.deleted_at IS NOT NULL AS professional_removed,
                 pr.verification_status::text AS verification_status
            FROM project_estimates e
            JOIN projects p ON p.id = e.project_id
            LEFT JOIN professionals pr ON pr.id = p.professional_id
           WHERE e.project_id = ${projectId} AND e.version = ${version}`,
    );
    if (!v) throw new ApiError('NOT_FOUND');
    const lines = await storedLines(run, projectId, version);
    const header = (await storedHeader(run, projectId, version))!;
    const pricing = v.pricing_version === null ? null : priceStored(header, lines);
    let business = v.business_snapshot;
    if (!business && v.status === 'draft') {
      const p = await loadProfileRow(run, v.professional_id);
      business = p ? { ...p, terms: p.default_terms } : null;
    }
    const share = new Map(pricing?.lines.map((l) => [l.key, l]) ?? []);
    const roomNames = [...new Set(lines.map((l) => l.room))];
    const fees = await this.rows<{
      option_key: string;
      title: string;
      scope: string;
      deliverables: string;
      exclusions: string;
      fee_paise: string;
      tax_paise: string;
      total_paise: string;
    }>(
      run,
      sql`SELECT option_key, title, scope, deliverables, exclusions, fee_paise, tax_paise,
                 total_paise
            FROM project_estimate_fee_options
           WHERE project_id = ${projectId} AND version = ${version} ORDER BY seq`,
    );
    const milestones = await this.rows<{
      title: string;
      amount_paise: string | null;
      basis: string | null;
      percent: string | null;
      planned_date: string;
    }>(
      run,
      sql`SELECT title, agreed_amount_paise AS amount_paise, basis, percent,
                 planned_date::text AS planned_date
            FROM project_estimate_milestones
           WHERE project_id = ${projectId} AND version = ${version} ORDER BY seq`,
    );
    const paid = milestones.filter((m) => m.amount_paise !== null);
    const [chosen] = await this.rows<{ option_key: string }>(
      run,
      sql`SELECT option_key FROM project_estimate_fee_choices
           WHERE project_id = ${projectId} AND version = ${version} AND kind = 'accepted'
           ORDER BY at DESC LIMIT 1`,
    );
    const net = (l: StoredLine) =>
      share.get(l.line_key)?.net_paise ?? Number(l.amount_paise) - Number(l.discount_paise);
    const name = business?.business_name || v.professional_name;
    return {
      title: 'Quote',
      version: v.version,
      status: v.status,
      quote_number: v.quote_number,
      sent_on: v.sent_on,
      valid_until: v.valid_until,
      expired: v.status === 'sent' && v.valid_until !== null && v.valid_until < todayIst(),
      business: business
        ? {
            business_name: business.business_name,
            address: business.address,
            state_code: business.state_code,
            gstin: business.gstin,
            phone: business.phone,
            email: business.email,
          }
        : null,
      business_note:
        !business && v.status !== 'draft' && v.pricing_version !== null && v.professional_removed
          ? 'Business details removed'
          : null,
      professional_verified: !v.professional_removed && isVerifiedNow(v.verification_status),
      rooms: roomNames.map((room) => {
        const own = lines.filter((l) => l.room === room);
        return {
          room,
          lines: own.map((l) => ({
            line_id: l.line_key,
            kind: l.kind,
            label: l.label,
            description: l.description,
            unit: l.unit,
            quantity: Number(l.quantity),
            length: l.length === null ? null : Number(l.length),
            width: l.width === null ? null : Number(l.width),
            rate: money(l.rate_paise),
            discount: money(l.discount_paise),
            amount: money(Number(l.amount_paise) - Number(l.discount_paise)),
            tax_treatment: l.tax_treatment ?? 'taxable',
            tax_rate_percent: l.tax_rate_percent === null ? null : Number(l.tax_rate_percent),
          })),
          total: money(own.reduce((a, l) => a + net(l), 0)),
        };
      }),
      totals: {
        subtotal: money(v.subtotal_paise),
        discount: money(v.discount_paise),
        tax: money(v.gst_paise ?? 0),
        round_off: money(v.round_off_paise),
        total: money(v.total_paise),
      },
      tax_rows: (pricing?.tax_rows ?? []).map((t) => ({
        rate_percent: t.rate_percent,
        taxable: money(t.taxable_paise),
        cgst: t.cgst_paise === null ? null : money(t.cgst_paise),
        sgst: t.sgst_paise === null ? null : money(t.sgst_paise),
        igst: t.igst_paise === null ? null : money(t.igst_paise),
        tax: money(t.tax_paise),
      })),
      fee_options: fees.map((f) => ({
        fee_option_id: f.option_key,
        title: f.title,
        scope: f.scope,
        deliverables: f.deliverables,
        exclusions: f.exclusions,
        fee: money(f.fee_paise),
        tax: money(f.tax_paise),
        total: money(f.total_paise),
        agreed: money(Number(v.total_paise) + Number(f.total_paise)),
        stages: stageAmounts(paid, Number(v.total_paise) + Number(f.total_paise)).amounts_paise.map(
          money,
        ),
      })),
      chosen_fee_option_id: chosen?.option_key ?? null,
      milestones: paid.map((m) => ({
        title: m.title,
        amount: money(m.amount_paise!),
        planned_date: m.planned_date,
        ...(m.percent === null ? {} : { percent: Number(m.percent) }),
      })),
      amount_in_words: amountInWords(Number(v.total_paise)),
      payment_terms: v.payment_terms,
      terms: business?.terms ?? '',
      payment_instructions: business?.payment_instructions ?? '',
      notes: [
        `Quote prepared by ${name}. Tatva records this document; it does not handle payments.`,
        'Tatva does not handle this money.',
      ],
      issues:
        v.status === 'draft'
          ? (pricing?.issues ?? []).map((i) => ({
              code: i.code,
              line_id: i.line_key,
              message: PRICING_ISSUE_TEXT[i.code],
            }))
          : [],
    };
  }

  // -- the PDF --------------------------------------------------------------------------------

  /** FR-10: either of the two people, for a sent version. A request in progress is returned as is. */
  async createExport(actor: UserActor, id: string, version: number): Promise<EstimateExport> {
    const doc = await this.read(actor, id, version);
    if (doc.status === 'draft') throw new ApiError('PROJECT_STATE', { reason: 'not_sent' });
    // Settings are read before the transaction, which holds one pool connection.
    const limit = await this.projects.limit('project_export_per_day');
    const made = await this.db.db.transaction(async (tx) => {
      const { row } = await this.projects.project(tx, actor, id, { lock: true });
      const [active] = await this.rows<{ id: string }>(
        tx,
        sql`SELECT id FROM project_estimate_exports
             WHERE project_id = ${row.id} AND version = ${version}
               AND status IN ('queued', 'rendering')`,
      );
      if (active) return { id: active.id, fresh: false };
      const [day] = await this.rows<{ n: number }>(
        tx,
        sql`SELECT count(*)::int AS n FROM project_estimate_exports
             WHERE project_id = ${row.id} AND created_at > now() - interval '1 day'`,
      );
      if (Number(day!.n) >= limit) throw this.projects.rateLimited(null, DAY_S);
      const [created] = await this.rows<{ id: string }>(
        tx,
        sql`INSERT INTO project_estimate_exports
              (project_id, version, requested_by_user_id, document)
            VALUES (${row.id}, ${version}, ${actor.userId}, ${JSON.stringify(doc)}::jsonb)
            RETURNING id`,
      );
      return { id: created!.id, fresh: true };
    });
    if (made.fresh) {
      const data: EstimateExportData = { export_id: made.id };
      await this.jobs.add(ESTIMATE_EXPORT_JOB, data, {
        jobId: `qe-${made.id}`,
        attempts: ESTIMATE_EXPORT_ATTEMPTS,
        backoff: { type: 'exponential', delay: 5_000 },
      });
    }
    return this.getExport(actor, id, version, made.id);
  }

  async getExport(
    actor: UserActor,
    id: string,
    version: number,
    exportId: string,
  ): Promise<EstimateExport> {
    await this.assertOn();
    const { row } = await this.projects.project(this.db.db, actor, id);
    const [r] = await this.rows<{
      status: EstimateExport['status'];
      page_count: number | null;
      byte_size: number | null;
      error_code: EstimateExport['error_code'];
      storage_key: string | null;
    }>(
      this.db.db,
      sql`SELECT x.status, x.page_count, x.byte_size, x.error_code, f.storage_key
            FROM project_estimate_exports x
            LEFT JOIN files f ON f.id = x.file_id AND f.deleted_at IS NULL
           WHERE x.id = ${exportId} AND x.project_id = ${row.id} AND x.version = ${version}`,
    );
    if (!r) throw new ApiError('NOT_FOUND');
    const signed = r.storage_key
      ? await this.storage.signedRead(r.storage_key, 'application/pdf', 300)
      : null;
    return {
      id: exportId,
      version,
      status: r.status,
      page_count: r.page_count,
      byte_size: r.byte_size,
      error_code: r.error_code,
      file_name: `estimate-v${version}.pdf`,
      url: signed?.url ?? null,
      url_expires_at: signed?.expiresAt.toISOString() ?? null,
    };
  }

  // -- share links ----------------------------------------------------------------------------

  private shareOut(r: {
    id: string;
    version: number;
    expires_at: string | Date;
    revoked_at: string | Date | null;
    view_count: number;
  }): QuoteShare {
    return {
      id: r.id,
      version: r.version,
      expires_at: iso(r.expires_at),
      revoked: r.revoked_at !== null,
      view_count: r.view_count,
    };
  }

  /** FR-9: the token is returned once; only its hash is kept. */
  async createShare(
    actor: UserActor,
    id: string,
    version: number,
    body: QuoteShareCreate,
  ): Promise<QuoteShareCreated> {
    await this.assertOn();
    return this.db.db.transaction(async (tx) => {
      const row = await this.writableJob(tx, actor, id);
      const header = await storedHeader(tx, row.id, version);
      if (!header) throw new ApiError('NOT_FOUND');
      if (header.status !== 'sent' && header.status !== 'accepted')
        throw new ApiError('PROJECT_STATE', { reason: 'not_sent' });
      const [live] = await this.rows<{ n: number }>(
        tx,
        sql`SELECT count(*)::int AS n FROM project_estimate_shares
             WHERE project_id = ${row.id} AND version = ${version}
               AND revoked_at IS NULL AND expires_at > now()`,
      );
      if (Number(live!.n) >= LIVE_SHARES_MAX)
        throw new ApiError('PROJECT_STATE', { reason: 'too_many_links' });
      const token = randomBytes(32).toString('base64url');
      const [share] = await this.rows<Parameters<QuoteService['shareOut']>[0]>(
        tx,
        sql`INSERT INTO project_estimate_shares
              (project_id, version, token_hash, created_by_user_id, expires_at)
            VALUES (${row.id}, ${version}, ${hash(token)}, ${actor.userId},
                    now() + make_interval(days => ${body.expires_in_days ?? 30}::int))
            RETURNING id, version, expires_at, revoked_at, view_count`,
      );
      return { share: this.shareOut(share!), token };
    });
  }

  async listShares(actor: UserActor, id: string, version: number): Promise<QuoteShareList> {
    await this.assertOn();
    const { row } = await this.projects.project(this.db.db, actor, id, { seat: 'professional' });
    const shares = await this.rows<Parameters<QuoteService['shareOut']>[0]>(
      this.db.db,
      sql`SELECT id, version, expires_at, revoked_at, view_count FROM project_estimate_shares
           WHERE project_id = ${row.id} AND version = ${version} ORDER BY created_at DESC`,
    );
    return { items: shares.map((s) => this.shareOut(s)) };
  }

  /** Allowed even on a closed or blocked job: taking a link away must always work. */
  async revokeShare(actor: UserActor, id: string, version: number, shareId: string): Promise<void> {
    await this.assertOn();
    const { row } = await this.projects.project(this.db.db, actor, id, { seat: 'professional' });
    const done = await this.rows(
      this.db.db,
      sql`UPDATE project_estimate_shares SET revoked_at = coalesce(revoked_at, now())
           WHERE id = ${shareId} AND project_id = ${row.id} AND version = ${version}
           RETURNING id`,
    );
    if (done.length === 0) throw new ApiError('NOT_FOUND');
  }

  /** A link that is unknown, expired, revoked or whose job or professional is gone: one answer. */
  private async linked(run: Runner, token: string) {
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) throw new ApiError('NOT_FOUND');
    const [link] = await this.rows<{
      id: string;
      project_id: string;
      version: number;
    }>(
      run,
      sql`SELECT s.id, s.project_id, s.version
            FROM project_estimate_shares s
            JOIN projects p ON p.id = s.project_id
            JOIN professionals pr ON pr.id = p.professional_id AND pr.deleted_at IS NULL
            JOIN users u ON u.id = pr.user_id AND u.status = 'active'
           WHERE s.token_hash = ${hash(token)} AND s.revoked_at IS NULL AND s.expires_at > now()
             AND p.status <> 'cancelled'`,
    );
    if (!link) throw new ApiError('NOT_FOUND');
    return link;
  }

  /** No sign-in: the document only, which names nobody on the client's side. */
  async publicDocument(token: string): Promise<QuoteDocument> {
    await this.assertOn();
    const link = await this.linked(this.db.db, token);
    const doc = await this.document(this.db.db, link.project_id, link.version);
    if (doc.status === 'draft') throw new ApiError('NOT_FOUND');
    await this.db.db.execute(sql`
      UPDATE project_estimate_shares SET view_count = view_count + 1, last_viewed_at = now()
       WHERE id = ${link.id}`);
    return { ...doc, issues: [] };
  }

  /** FR-9, D-DQ-02: "indicated" is a note to the professional. It never accepts anything. */
  async indicate(token: string, optionId: string): Promise<QuoteIndicated> {
    await this.assertOn();
    return this.db.db.transaction(async (tx) => {
      const link = await this.linked(tx, token);
      const [open] = await this.rows<{ ok: boolean }>(
        tx,
        sql`SELECT e.status = 'sent' AND (e.valid_until IS NULL OR e.valid_until >= ${todayIst()}::date)
                   AND NOT ${sql.raw(blockedBetweenSql('p.homeowner_user_id', 'pr.user_id'))} AS ok
              FROM project_estimates e
              JOIN projects p ON p.id = e.project_id
              JOIN professionals pr ON pr.id = p.professional_id
             WHERE e.project_id = ${link.project_id} AND e.version = ${link.version} FOR UPDATE OF e`,
      );
      if (!open?.ok) throw new ApiError('NOT_FOUND');
      const [n] = await this.rows<{ n: number }>(
        tx,
        sql`SELECT count(*)::int AS n FROM project_estimate_fee_choices WHERE via_share_id = ${link.id}`,
      );
      if (Number(n!.n) >= INDICATIONS_PER_LINK)
        throw new ApiError('PROJECT_STATE', { reason: 'too_many_choices' });
      const written = await this.rows(
        tx,
        sql`INSERT INTO project_estimate_fee_choices (project_id, version, option_key, via_share_id, kind)
            SELECT project_id, version, option_key, ${link.id}, 'indicated'
              FROM project_estimate_fee_options
             WHERE project_id = ${link.project_id} AND version = ${link.version}
               AND option_key = ${optionId}
            RETURNING id`,
      );
      if (written.length === 0) throw new ApiError('NOT_FOUND');
      return { fee_option_id: optionId, kind: 'indicated' as const };
    });
  }

  // -- the professional's list ----------------------------------------------------------------

  /** INT-05 FR-5: the newest quote of each of the caller's own jobs. Priced versions only. */
  async myQuotes(actor: UserActor): Promise<ProQuoteList> {
    await this.assertOn();
    const today = todayIst();
    const rows = await this.rows<{
      job_id: string;
      job_title: string;
      client_name: string;
      version: number;
      quote_number: string | null;
      status: QuoteDocument['status'];
      total_paise: string;
      agreed_paise: string | null;
      valid_until: string | null;
      view_count: number;
      last_viewed_at: string | Date | null;
      indicated_option: string | null;
      decline_reason: string | null;
      fee_options: number;
    }>(
      this.db.db,
      sql`SELECT p.id AS job_id, p.title AS job_title,
                 CASE WHEN hu.deleted_at IS NULL
                   THEN coalesce(split_part(nullif(btrim(hu.name), ''), ' ', 1), 'Client')
                   ELSE 'Former member' END AS client_name,
                 e.version, e.quote_number, e.status, e.total_paise,
                 CASE WHEN e.status = 'accepted' AND e.version = p.accepted_estimate_version
                   THEN ${AGREED_TOTAL} END AS agreed_paise,
                 e.valid_until::text AS valid_until, e.decline_reason,
                 (SELECT count(*)::int FROM project_estimate_fee_options fo
                   WHERE fo.project_id = p.id AND fo.version = e.version) AS fee_options,
                 coalesce(s.views, 0)::int AS view_count, s.last_viewed_at,
                 (SELECT o.title FROM project_estimate_fee_choices c
                    JOIN project_estimate_fee_options o
                      ON o.project_id = c.project_id AND o.version = c.version
                     AND o.option_key = c.option_key
                   WHERE c.project_id = p.id AND c.version = e.version AND c.kind = 'indicated'
                   ORDER BY c.at DESC LIMIT 1) AS indicated_option
            FROM projects p
            JOIN professionals pr ON pr.id = p.professional_id AND pr.user_id = ${actor.userId}
            JOIN users hu ON hu.id = p.homeowner_user_id
            JOIN LATERAL (SELECT * FROM project_estimates x
                           WHERE x.project_id = p.id AND x.pricing_version IS NOT NULL
                           ORDER BY x.version DESC LIMIT 1) e ON true
            LEFT JOIN LATERAL (SELECT sum(view_count) AS views, max(last_viewed_at) AS last_viewed_at
                                 FROM project_estimate_shares sh
                                WHERE sh.project_id = p.id AND sh.version = e.version) s ON true
           ORDER BY e.updated_at DESC, p.id LIMIT 100`,
    );
    const toStart = await this.rows<ProQuoteList['to_start'][number]>(
      this.db.db,
      sql`SELECT p.id AS job_id, p.title AS job_title,
                 coalesce(split_part(nullif(btrim(hu.name), ''), ' ', 1), 'Client') AS client_name
            FROM projects p
            JOIN professionals pr ON pr.id = p.professional_id AND pr.user_id = ${actor.userId}
            JOIN users hu ON hu.id = p.homeowner_user_id AND hu.deleted_at IS NULL
           WHERE p.status IN ('proposed', 'active')
             AND NOT EXISTS (SELECT 1 FROM project_estimates x
                              WHERE x.project_id = p.id AND x.pricing_version IS NOT NULL)
           ORDER BY p.updated_at DESC, p.id LIMIT 100`,
    );
    return {
      to_start: toStart,
      items: rows.map((r) => ({
        job_id: r.job_id,
        job_title: r.job_title,
        client_name: r.client_name,
        version: r.version,
        quote_number: r.quote_number,
        status:
          r.status === 'sent' && r.valid_until !== null && r.valid_until < today
            ? 'expired'
            : r.status === 'withdrawn'
              ? 'superseded'
              : r.status,
        // Once accepted, what was agreed: the chosen fee option is in it, so none is left to choose.
        total: money(r.agreed_paise ?? r.total_paise),
        valid_until: r.valid_until,
        view_count: r.view_count,
        last_viewed_at: r.last_viewed_at === null ? null : iso(r.last_viewed_at),
        indicated_option: r.indicated_option,
        decline_reason: r.decline_reason,
        ...(r.fee_options > 0 &&
        r.status !== 'accepted' &&
        clientHasFeature(CLIENT_FEATURE.quoteFees)
          ? { fee_options: r.fee_options }
          : {}),
      })),
    };
  }

  // -- comparison -----------------------------------------------------------------------------

  /** FR-11: the homeowner's own jobs in one home project, each at its latest sent version. */
  async compare(actor: UserActor, homeProjectId: string, raw: string): Promise<JobQuoteCompare> {
    await this.assertOn();
    const ids = [...new Set(raw.split(','))];
    if (ids.length > 3 || !ids.every((i) => UUID.test(i))) throw issue('$.job_ids', 'one_to_three');
    const jobs: JobQuoteCompare['jobs'] = [];
    const rooms: Map<string | null, JobQuoteCompare['jobs'][number]['total']>[] = [];
    /** Each room as it was first written, for the page to show. */
    const spelled = new Map<string, string>();
    for (const jobId of ids) {
      const [job] = await this.rows<{ version: number | null; name: string }>(
        this.db.db,
        sql`SELECT coalesce(p.professional_name, pr.display_name, '') AS name,
                   (SELECT max(e.version) FROM project_estimates e
                     WHERE e.project_id = p.id
                       AND e.status IN ('sent', 'accepted', 'declined')) AS version
              FROM projects p LEFT JOIN professionals pr ON pr.id = p.professional_id
             WHERE p.id = ${jobId} AND p.home_project_id = ${homeProjectId}
               AND p.homeowner_user_id = ${actor.userId}`,
      );
      if (!job) throw new ApiError('NOT_FOUND');
      if (job.version === null) continue;
      const doc = await this.document(this.db.db, jobId, Number(job.version));
      const agreed = doc.status === 'accepted';
      // What was agreed includes the fee chosen, so it is compared with it.
      const fee = agreed
        ? doc.fee_options.find((f) => f.fee_option_id === doc.chosen_fee_option_id)
        : undefined;
      const total = money(doc.totals.total.paise + (fee?.total.paise ?? 0));
      jobs.push({
        job_id: jobId,
        professional_name: job.name,
        version: doc.version,
        valid_until: doc.valid_until,
        expired: doc.expired,
        discount: doc.totals.discount,
        tax: money(doc.totals.tax.paise + (fee?.tax.paise ?? 0)),
        total,
        fee_options: agreed ? [] : doc.fee_options.map((f) => ({ title: f.title, total: f.total })),
        difference: jobs.length === 0 ? null : quoteDifference(total.paise, jobs[0]!.total.paise),
        ...(agreed && clientHasFeature(CLIENT_FEATURE.compareAccepted)
          ? { accepted: { option: fee?.title ?? null } }
          : {}),
      });
      // Room names are matched ignoring case and surrounding space.
      const byName = new Map<string | null, JobQuoteCompare['jobs'][number]['total']>();
      for (const r of doc.rooms) {
        const key = r.room === null ? null : r.room.trim().toLowerCase();
        if (key !== null && !spelled.has(key)) spelled.set(key, r.room!.trim());
        byName.set(key, money((byName.get(key)?.paise ?? 0) + r.total.paise));
      }
      rooms.push(byName);
    }
    const names = [...new Set(rooms.flatMap((m) => [...m.keys()]))];
    return {
      jobs,
      rooms: names.map((room) => {
        const totals = rooms.map((m) => m.get(room) ?? null);
        const first = totals[0] ?? null;
        return {
          room: room === null ? null : (spelled.get(room) ?? room),
          totals,
          differences: totals.map((t, i) =>
            i === 0 || !t || !first ? null : quoteDifference(t.paise, first.paise),
          ),
        };
      }),
    };
  }
}
