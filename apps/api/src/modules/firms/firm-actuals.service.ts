import {
  actualNeedsReason,
  type ActualRow,
  type FirmActual,
  type FirmActualCreate,
  type FirmActuals,
  type QuoteCheckCreate,
  type QuoteCheckList,
  type QuoteFault,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import type { Runner } from '../conversations/conversation-views';
import { money } from '../quotation-studio/library.service';
import { QuoteService } from '../quotation-studio/quote.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { firmJobAccess, type FirmJobRef } from './firm-access';
import { invalid, rowsOf } from './firms.service';

type When = Date | string;
const iso = (d: When) => new Date(d).toISOString();
const todayIst = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

interface ActualDbRow {
  id: string;
  line_key: string | null;
  label: string | null;
  quantity: string | null;
  amount_paise: string;
  source: FirmActual['source'];
  source_ref: string;
  dated_on: string;
  reason: FirmActual['reason'];
  replaces_id: string | null;
  person: string | null;
  created_at: When;
}

/**
 * A named person's check of a final version, which is what opens it for a client
 * (`QuoteService.assertChecked`), and what each line of the agreed version cost. The quote is only
 * read: neither a check nor a cost changes a figure in it. 404 while `lab_actuals` is off.
 */
@Injectable()
export class FirmActualsService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly quotes: QuoteService,
    private readonly audit: AuditService,
  ) {}

  private async assertOn(): Promise<void> {
    await this.flags.assertFirms();
    await this.flags.assertOn('lab_actuals');
  }

  private log(tx: Tx, actor: UserActor, jobId: string, action: string, after: object) {
    return this.audit.write(tx, {
      actor: { actorType: 'user', actorId: actor.userId },
      action,
      entityType: 'project',
      entityId: jobId,
      after: { ...after },
    });
  }

  async checks(actor: UserActor, ref: FirmJobRef, version: number): Promise<QuoteCheckList> {
    await this.assertOn();
    await firmJobAccess(this.handle.db, actor.userId, ref, 'price.read');
    const rows = await rowsOf<{ faults: QuoteFault[]; person: string | null; created_at: When }>(
      this.handle.db,
      sql`SELECT c.faults, c.created_at, nullif(split_part(btrim(u.name), ' ', 1), '') AS person
            FROM firm_quote_checks c LEFT JOIN users u ON u.id = c.checked_by_user_id
           WHERE c.project_id = ${ref.id} AND c.version = ${version} ORDER BY c.seq DESC LIMIT 50`,
    );
    const data = rows.map((r) => ({
      checked_by: r.person,
      checked_at: iso(r.created_at),
      right: r.faults.length === 0,
      faults: r.faults,
    }));
    return { may_send: data[0]?.right ?? false, data };
  }

  async check(
    actor: UserActor,
    ref: FirmJobRef,
    version: number,
    body: QuoteCheckCreate,
  ): Promise<QuoteCheckList> {
    await this.assertOn();
    await this.handle.db.transaction(async (tx) => {
      await firmJobAccess(tx, actor.userId, ref, 'approval.record', true);
      const [quote] = await rowsOf<{ status: string; total: string }>(
        tx,
        sql`SELECT status::text AS status, total_paise::text AS total FROM project_estimates
             WHERE project_id = ${ref.id} AND version = ${version}`,
      );
      if (!quote) throw new ApiError('NOT_FOUND');
      if (quote.status === 'draft') throw new ApiError('PROJECT_STATE', { reason: 'not_final' });
      if (Number(quote.total) !== body.total_paise)
        throw new ApiError('PROJECT_STATE', { reason: 'total_changed' });
      const lines = new Set(
        (
          await rowsOf<{ k: string }>(
            tx,
            sql`SELECT line_key AS k FROM project_estimate_lines
                 WHERE project_id = ${ref.id} AND version = ${version}`,
          )
        ).map((l) => l.k),
      );
      if (body.faults.some((f) => f.line_id !== null && !lines.has(f.line_id)))
        throw invalid('$.faults', 'unknown_line');
      await tx.execute(sql`
        INSERT INTO firm_quote_checks (project_id, version, total_paise, faults, checked_by_user_id)
        VALUES (${ref.id}, ${version}, ${body.total_paise}, ${JSON.stringify(body.faults)}::jsonb,
                ${actor.userId})`);
      // A link to a version somebody found wrong must not keep showing it.
      if (body.faults.length > 0)
        await tx.execute(sql`
          UPDATE project_estimate_shares SET revoked_at = now()
           WHERE project_id = ${ref.id} AND version = ${version} AND revoked_at IS NULL`);
      await this.log(tx, actor, ref.id, 'firm_job.quote_check', {
        version,
        faults: body.faults.length,
      });
    });
    return this.checks(actor, ref, version);
  }

  private stored(run: Runner, jobId: string, version: number): Promise<ActualDbRow[]> {
    return rowsOf<ActualDbRow>(
      run,
      sql`SELECT a.id, a.line_key, a.label, a.quantity::text AS quantity,
                 a.amount_paise::text AS amount_paise, a.source, a.source_ref,
                 a.dated_on::text AS dated_on, a.reason, a.replaces_id, a.created_at,
                 nullif(split_part(btrim(u.name), ' ', 1), '') AS person
            FROM firm_actuals a LEFT JOIN users u ON u.id = a.recorded_by_user_id
           WHERE a.project_id = ${jobId} AND a.version = ${version} ORDER BY a.seq`,
    );
  }

  /** Every version that is agreed now, the latest yes first: one for each room, or the whole job's. */
  private agreed(run: Runner, jobId: string): Promise<FirmActuals['agreed']> {
    return rowsOf(
      run,
      sql`SELECT e.version, x.content->>'title' AS room FROM project_estimates e
            LEFT JOIN firm_proposals x ON x.project_id = e.project_id AND x.version = e.version
           WHERE e.project_id = ${jobId} AND e.status = 'accepted'
           ORDER BY e.decided_at DESC, e.version DESC`,
    );
  }

  /** The version that was asked for, which has to be agreed, or the one agreed to last. */
  private pick(agreed: FirmActuals['agreed'], asked: number | undefined): number {
    const found = agreed.find((a) => asked === undefined || a.version === asked);
    if (!found) throw new ApiError('PROJECT_STATE', { reason: 'no_approval' });
    return found.version;
  }

  async compare(actor: UserActor, ref: FirmJobRef, asked?: number): Promise<FirmActuals> {
    await this.assertOn();
    const { db } = this.handle;
    const job = await firmJobAccess(db, actor.userId, ref, 'price.write');
    const agreed = await this.agreed(db, ref.id);
    const version = this.pick(agreed, asked);
    const doc = await this.quotes.read(actor, ref, version);
    const [head] = await rowsOf<{ gst_mode: string | null }>(
      db,
      sql`SELECT gst_mode FROM project_estimates WHERE project_id = ${ref.id} AND version = ${version}`,
    );
    const all = await this.stored(db, ref.id, version);
    const replaced = new Map(all.flatMap((a) => (a.replaces_id ? [[a.replaces_id, a]] : [])));
    /** The newest row that stands for this one, and how often it was corrected. */
    const newest = (first: ActualDbRow): FirmActual => {
      let row = first;
      let corrections = 0;
      for (let next = replaced.get(row.id); next; next = replaced.get(row.id)) {
        row = next;
        corrections += 1;
      }
      return {
        id: row.id,
        label: row.label,
        quantity: row.quantity === null ? null : Number(row.quantity),
        amount: money(row.amount_paise),
        source: row.source,
        source_ref: row.source_ref,
        dated_on: row.dated_on,
        reason: row.reason,
        recorded_by: row.person,
        recorded_at: iso(row.created_at),
        corrections,
      };
    };
    const firsts = all.filter((a) => a.replaces_id === null);
    const ofLine = new Map(firsts.flatMap((a) => (a.line_key ? [[a.line_key, newest(a)]] : [])));
    const extras = firsts.filter((a) => a.line_key === null).map(newest);
    const rows: ActualRow[] = doc.rooms.flatMap((r) =>
      r.lines.map((l) => {
        const actual = ofLine.get(l.line_id) ?? null;
        return {
          line_id: l.line_id,
          room: r.room,
          label: l.label,
          unit: l.unit,
          quoted_quantity: l.quantity,
          quoted: l.amount,
          actual,
          left: actual && money(l.amount.paise - actual.amount.paise),
          needs_reason:
            actual !== null &&
            actualNeedsReason(
              { quantity: l.quantity, paise: l.amount.paise },
              { quantity: actual.quantity, paise: actual.amount.paise },
            ),
        };
      }),
    );
    const sum = (n: number[]) => n.reduce((a, b) => a + b, 0);
    const quoted = sum(doc.rooms.map((r) => r.total.paise));
    const cost = sum(
      [...rows.flatMap((r) => r.actual ?? []), ...extras].map((a) => a.amount.paise),
    );
    const missing = rows.filter((r) => r.actual === null).length;
    return {
      version,
      agreed,
      quote_number: doc.quote_number,
      gst_included: head!.gst_mode === 'inclusive',
      rows,
      extras,
      totals: {
        discount: money(sum(rows.map((r) => r.quoted.paise)) - quoted),
        quoted: money(quoted),
        actual: money(cost),
        left: money(quoted - cost),
        lines_without_cost: missing,
        without_reason:
          rows.filter((r) => r.needs_reason && r.actual!.reason === null).length +
          extras.filter((x) => x.reason === null).length,
      },
      state: job.status !== 'closed' ? 'job_open' : missing > 0 ? 'incomplete' : 'final',
    };
  }

  async add(
    actor: UserActor,
    ref: FirmJobRef,
    body: FirmActualCreate,
    asked?: number,
  ): Promise<FirmActuals> {
    await this.assertOn();
    if (body.dated_on > todayIst()) throw invalid('$.dated_on', 'future_day');
    await this.handle.db.transaction(async (tx) => {
      const job = await firmJobAccess(tx, actor.userId, ref, 'price.write', true);
      const version = this.pick(await this.agreed(tx, ref.id), asked);
      // The last bills come after the work, so a job that is done still takes them.
      if (job.status === 'cancelled') throw new ApiError('PROJECT_STATE', { reason: 'dropped' });
      const all = await this.stored(tx, ref.id, version);
      if (all.some((a) => a.id === body.id)) return;
      if (body.replaces) {
        const old = all.find((a) => a.id === body.replaces);
        if (!old || old.line_key !== body.line_id) throw invalid('$.replaces', 'unknown_row');
        if (all.some((a) => a.replaces_id === body.replaces))
          throw new ApiError('PROJECT_STATE', { reason: 'already_there' });
      } else if (body.line_id && all.some((a) => a.line_key === body.line_id))
        throw new ApiError('PROJECT_STATE', { reason: 'already_there' });
      if (body.line_id) {
        const [line] = await rowsOf<object>(
          tx,
          sql`SELECT 1 FROM project_estimate_lines
               WHERE project_id = ${ref.id} AND version = ${version} AND line_key = ${body.line_id}`,
        );
        if (!line) throw invalid('$.line_id', 'unknown_line');
      }
      const made = await rowsOf<{ id: string }>(
        tx,
        sql`INSERT INTO firm_actuals (id, project_id, version, line_key, label, quantity, amount_paise,
                                      source, source_ref, dated_on, reason, replaces_id, recorded_by_user_id)
            VALUES (${body.id}, ${ref.id}, ${version}, ${body.line_id}, ${body.label}, ${body.quantity},
                    ${body.amount_paise}, ${body.source}, ${body.source_ref}, ${body.dated_on}::date,
                    ${body.reason}, ${body.replaces}, ${actor.userId})
            ON CONFLICT (id) DO NOTHING RETURNING id`,
      );
      if (made.length === 0) throw new ApiError('NOT_FOUND');
      await this.log(tx, actor, ref.id, 'firm_job.actual_add', { version });
    });
    return this.compare(actor, ref, asked);
  }
}
