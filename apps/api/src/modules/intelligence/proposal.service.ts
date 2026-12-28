import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  proposalChanges,
  roomTitle,
  type ProposalAnswer,
  type ProposalAnswerBody,
  type ProposalBlocker,
  type ProposalContent,
  type ProposalDesk,
  type ProposalDifference,
  type ProposalMake,
  type ProposalState,
  type ProposalSummary,
  type ProposalView,
  type QuoteDocument,
  type ProposalWork,
} from '@tatva/contracts';
import { canonicalJson } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { firmAccess, firmJobAccess, firmJobLabel, sameRoom } from '../firms/firm-access';
import { rowsOf } from '../firms/firms.service';
import { money } from '../quotation-studio/library.service';
import { QuoteService } from '../quotation-studio/quote.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { FirmEngineService } from './firm-engine.service';
import { CostSheetService } from './cost-sheet.service';

const CHANGES_MAX = 20;
const iso = (d: Date | string) => new Date(d).toISOString();

type Work = ProposalWork & { basis: string };
/** Everything a price and its words are made from; a version itself never changes. */
const basisOf = (r: Awaited<ReturnType<CostSheetService['read']>>) =>
  canonicalJson([r.version.n, r.rates, r.more, roomTitle(r.project)]);

interface Kept {
  project_id: string;
  version: number;
  design_version: number;
  content: ProposalContent;
  fingerprint: string;
  created_at: Date | string;
  /** The firm wrote the agreement down itself. */
  recorded: boolean;
  /** What the firm's newest check of it said, or null when nobody has checked it. */
  right: boolean | null;
  /** Where the work of this version is done. */
  state_code: string | null;
  answers: { kind: ProposalAnswer['kind']; name: string; note: string | null; at: string }[];
}

/**
 * A proposal is a final version of the job's quote and what it was made from, written in one
 * step and never changed. Its fingerprint covers the plan, the scope and the quote. A client agrees
 * to a fingerprint, so a yes can never come to stand for something else.
 */
@Injectable()
export class ProposalService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly audit: AuditService,
    private readonly costs: CostSheetService,
    private readonly quotes: QuoteService,
    private readonly engine: FirmEngineService,
  ) {}

  private async inFirm<T>(
    actor: UserActor,
    firmId: string,
    need: 'price.read' | 'price.write',
    work: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    await this.flags.assertFirms();
    await this.flags.assertOn('lab_cost_sheet');
    await this.flags.assertOn('lab_proposal');
    await firmAccess(this.handle.db, actor.userId, firmId, need);
    return this.handle.db.transaction(work);
  }

  async desk(actor: UserActor, firmId: string, id: string): Promise<ProposalDesk> {
    const work = await this.work(actor, firmId, id, 'price.read');
    return this.inFirm(actor, firmId, 'price.read', (tx) => this.deskIn(tx, firmId, id, work));
  }

  /** What the engine makes of the design and rates as they are now, and what it was asked with. */
  private async work(
    actor: UserActor,
    firmId: string,
    id: string,
    need: 'price.read' | 'price.write',
  ): Promise<Work> {
    const from = await this.inFirm(actor, firmId, need, (tx) =>
      this.costs.read(tx, firmId, id, null),
    );
    const { project, version, rates, more } = from;
    const title = roomTitle(project);
    const done = await this.engine.costs.proposal({ version, rates, more, title });
    return { ...done, basis: basisOf(from) };
  }

  private async deskIn(tx: Tx, firmId: string, id: string, work: Work): Promise<ProposalDesk> {
    const from = await this.costs.read(tx, firmId, id, null);
    // Saved by somebody while the price was worked out: nothing is shown or made from a mixture.
    if (basisOf(from) !== work.basis)
      throw new ApiError('DESIGN_VERSION_CONFLICT', { reason: 'design_changed' });
    const { version } = from;
    const waiting = (from.project as { proposal?: unknown }).proposal;
    const { sheet, content, problems } = work;
    const [firm] = await rowsOf<{ address: string; gstin: string | null; state: string | null }>(
      tx,
      sql`SELECT address, gstin, coalesce(left(gstin, 2), state_code) AS state
            FROM firms WHERE id = ${firmId}`,
    );
    const [last] = await rowsOf<{ id: string }>(
      tx,
      sql`SELECT p.id FROM firm_proposals x JOIN projects p ON p.id = x.project_id
           WHERE x.firm_id = ${firmId} AND x.design_id = ${id} AND p.status <> 'cancelled'
           ORDER BY x.created_at DESC LIMIT 1`,
    );
    // A client's room belongs to its job from the start (0467), so it can only go to that client.
    const [own] = await rowsOf<{ job_id: string | null }>(
      tx,
      sql`SELECT job_id FROM intelligence_projects WHERE id = ${id} AND firm_id = ${firmId}`,
    );
    const jobId = own?.job_id ?? last?.id;
    const job = jobId ? await firmJobLabel(tx, jobId) : null;
    const kept = job && last ? await this.kept(tx, job.id, id) : [];
    const quotes = new Map<number, QuoteDocument>();
    for (const k of kept)
      quotes.set(k.version, await this.quotes.documentIn(tx, job!.id, k.version));
    const checks = await this.flags.isOn('lab_actuals');
    const proposals = kept.map((k): ProposalSummary => {
      const doc = quotes.get(k.version)!;
      return {
        version: k.version,
        design_version: k.design_version,
        state: stateOf(k, doc),
        quote_number: doc.quote_number,
        total: doc.totals.total,
        fingerprint: k.fingerprint,
        made_at: iso(k.created_at),
        valid_until: doc.valid_until,
        answers: k.answers,
        recorded_by_firm: k.recorded,
        check: !checks ? null : k.right === null ? 'needed' : k.right ? 'right' : 'wrong',
      };
    });
    const newest = kept[0] && quotes.get(kept[0].version);
    const says = canonicalJson(content);
    const current = proposals.find(
      (p) =>
        (p.state === 'open' || p.state === 'agreed') &&
        canonicalJson(kept.find((k) => k.version === p.version)!.content) === says,
    );
    const agreed = proposals.find((p) => p.state === 'agreed');
    const old = agreed && kept.find((k) => k.version === agreed.version);
    const total = money(sheet.total_paise);
    const count = (code: ProposalBlocker['code'], n: number): ProposalBlocker[] =>
      n ? [{ code, count: n }] : [];
    return {
      now: {
        design_version: version.n,
        content,
        subtotal: money(sheet.subtotal_paise),
        gst_percent: sheet.gst_percent,
        total,
      },
      blockers: [
        ...count('example_rates', sheet.example_lines),
        ...count('rate_needed', sheet.lines.filter((l) => l.from === 'needed').length),
        ...(problems.length
          ? [{ code: 'plan_problem' as const, count: problems.length, detail: problems[0]!.slice(0, 400) }] // prettier-ignore
          : []),
        ...(waiting ? [{ code: 'change_waiting' as const }] : []),
        ...(firm!.address.trim() ? [] : [{ code: 'business_details' as const }]),
        ...(sheet.gst_percent > 0 && !firm!.gstin ? [{ code: 'gstin' as const }] : []),
      ],
      look_at: work.advice.slice(0, 60).map((t) => t.slice(0, 400)),
      job,
      proposals,
      current: current?.version ?? null,
      since_agreed:
        agreed && old && canonicalJson(old.content) !== says
          ? difference(old, agreed.total, content, total)
          : null,
      state_code: kept[0]?.state_code ?? firm!.state,
      payment_terms: newest?.payment_terms ?? '',
    };
  }

  /** The proposals of one room of a job, newest first, with what was answered. */
  private async kept(run: Tx | DbHandle['db'], jobId: string, room: string): Promise<Kept[]> {
    return rowsOf<Kept>(
      run,
      sql`SELECT x.project_id, x.version, x.design_version, x.content, x.fingerprint, x.created_at,
                 (SELECT e.place_of_supply_state_code FROM project_estimates e
                   WHERE e.project_id = x.project_id AND e.version = x.version) AS state_code,
                 EXISTS (SELECT 1 FROM project_estimates e
                          WHERE e.project_id = x.project_id AND e.version = x.version
                            AND e.decided_by_user_id IS NOT NULL) AS recorded,
                 (SELECT h.faults = '[]'::jsonb FROM firm_quote_checks h
                   WHERE h.project_id = x.project_id AND h.version = x.version
                   ORDER BY h.seq DESC LIMIT 1) AS "right",
                 coalesce((SELECT jsonb_agg(jsonb_build_object('kind', a.kind, 'name', a.name,
                             'note', a.note, 'at', to_char(a.created_at AT TIME ZONE 'UTC',
                             'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY a.seq)
                             FROM firm_proposal_answers a
                            WHERE a.project_id = x.project_id AND a.version = x.version), '[]') AS answers
            FROM firm_proposals x WHERE x.project_id = ${jobId} AND x.design_id = ${room}
           ORDER BY x.version DESC`,
    );
  }

  async make(actor: UserActor, firmId: string, id: string, b: ProposalMake): Promise<ProposalDesk> {
    const work = await this.work(actor, firmId, id, 'price.write');
    return this.inFirm(actor, firmId, 'price.write', async (tx) => {
      const ref = { firm_id: firmId, id: b.job_id };
      await firmJobAccess(tx, actor.userId, ref, 'price.write', true);
      const desk = await this.deskIn(tx, firmId, id, work);
      if (desk.now.design_version !== b.design_version)
        throw new ApiError('DESIGN_VERSION_CONFLICT', { reason: 'design_changed' });
      if (desk.now.total.paise !== b.total_paise)
        throw new ApiError('DESIGN_VERSION_CONFLICT', { reason: 'total_changed' });
      if (desk.blockers.length)
        throw new ApiError('PROJECT_STATE', { reason: 'not_ready', blockers: desk.blockers });
      if (desk.job && desk.job.id !== b.job_id)
        throw new ApiError('PROJECT_STATE', { reason: 'other_job' });
      if (desk.current !== null) throw new ApiError('PROJECT_STATE', { reason: 'already_made' });
      // Each room of the job has its own proposals. A quote for the whole job, or a design that is no
      // room of it, does not stand beside them.
      const [others] = await rowsOf<{ any: boolean; bad: boolean }>(
        tx,
        sql`SELECT count(*) > 0 AS any, coalesce(bool_or(x.version IS NULL OR (x.design_id <> ${id}
                     AND ${desk.proposals.length === 0} AND NOT EXISTS (SELECT 1 FROM intelligence_projects d
                                      WHERE d.id = ${id} AND d.job_id = e.project_id))), false) AS bad
              FROM project_estimates e
              LEFT JOIN firm_proposals x ON x.project_id = e.project_id AND x.version = e.version
             WHERE e.project_id = ${b.job_id}`,
      );
      if (others!.bad) throw new ApiError('PROJECT_STATE', { reason: 'job_has_other_quote' });
      const { content, gst_percent } = desk.now;
      const doc = await this.quotes.makeFinalIn(
        tx,
        actor,
        ref,
        {
          lines: content.pieces.map((p) => ({
            room: content.plan.rooms[0]?.name ?? null,
            kind: 'other' as const,
            label: p.piece,
            unit: 'lot' as const,
            rate_paise: p.amount_paise,
            spec: null,
            source: null,
            description: p.facts.join('. ').slice(0, 500) || null,
            pricing_method: 'lump_sum' as const,
            quantity: null,
            length: null,
            width: null,
            discount: null,
            tax_treatment: gst_percent > 0 ? ('taxable' as const) : ('non_taxable' as const),
            tax_rate_percent: gst_percent > 0 ? gst_percent : null,
          })),
          payment_terms: b.payment_terms,
          gst_mode: 'exclusive',
          place_of_supply_state_code: b.place_of_supply_state_code,
          document_discount: null,
          round_to_rupee: true,
          valid_until: b.valid_until,
          milestones: [],
        },
        // The job's versions are counted together, and every one after the first says why it is there.
        others!.any && desk.proposals.length === 0
          ? `First proposal for this room: ${content.title}`
          : b.change_reason,
        id,
      );
      await tx.execute(sql`
        INSERT INTO firm_proposals (project_id, version, firm_id, design_id, design_version, content,
                                    fingerprint, created_by_user_id)
        VALUES (${b.job_id}, ${doc.version}, ${firmId}, ${id}, ${b.design_version},
                ${JSON.stringify(content)}::jsonb, ${fingerprint(content, doc)}, ${actor.userId})`);
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: 'firm.proposal_make',
        entityType: 'project',
        entityId: b.job_id,
        after: { version: doc.version, design_version: b.design_version },
      });
      return this.deskIn(tx, firmId, id, work);
    });
  }

  // -- the private link -------------------------------------------------------------------------

  async open(token: string): Promise<ProposalView> {
    await this.assertLinksOn();
    return this.handle.db.transaction(async (tx) => {
      const link = await this.quotes.linkIn(tx, token);
      const view = await this.view(tx, link);
      await tx.execute(sql`
        UPDATE project_estimate_shares SET view_count = view_count + 1, last_viewed_at = now()
         WHERE id = ${link.id}`);
      return view;
    });
  }

  private async assertLinksOn(): Promise<void> {
    await this.flags.assertFirms();
    await this.flags.assertOn('lab_proposal');
  }

  private async view(tx: Tx, link: { project_id: string; version: number }): Promise<ProposalView> {
    const [of] = await rowsOf<{ design_id: string }>(
      tx,
      sql`SELECT design_id FROM firm_proposals
           WHERE project_id = ${link.project_id} AND version = ${link.version}`,
    );
    if (!of) throw new ApiError('NOT_FOUND');
    const kept = await this.kept(tx, link.project_id, of.design_id);
    const mine = kept.find((k) => k.version === link.version);
    if (!mine) throw new ApiError('NOT_FOUND');
    const document = await this.quotes.documentIn(tx, link.project_id, link.version);
    let since_agreed: ProposalDifference | null = null;
    // The newest version before this one that somebody agreed to.
    const was = kept.find((k) => k.version < link.version && agreedOnce(k));
    if (was) {
      const doc = await this.quotes.documentIn(tx, link.project_id, was.version);
      since_agreed = difference(was, doc.totals.total, mine.content, document.totals.total);
    }
    return {
      document: { ...document, issues: [] },
      content: mine.content,
      fingerprint: mine.fingerprint,
      state: stateOf(mine, document),
      answers: mine.answers,
      recorded_by_firm: mine.recorded,
      since_agreed,
    };
  }

  async answer(token: string, b: ProposalAnswerBody): Promise<ProposalView> {
    await this.assertLinksOn();
    return this.handle.db.transaction(async (tx) => {
      const link = await this.quotes.linkIn(tx, token);
      const at = sql`project_id = ${link.project_id} AND version = ${link.version}`;
      await tx.execute(sql`SELECT 1 FROM project_estimates WHERE ${at} FOR UPDATE`);
      const now = await this.view(tx, link);
      const refuse = (reason: string) => new ApiError('PROJECT_STATE', { reason });
      if (now.state === 'broken') throw refuse('broken');
      if (b.fingerprint !== now.fingerprint) throw refuse('changed');
      if (b.kind === 'approved') {
        // The answer to this very yes was lost on its way, and the page sends it once more.
        if (now.state === 'agreed' && now.answers.some((a) => a.kind === 'approved')) return now;
        if (now.state !== 'open') throw refuse(now.state);
        if (b.total_paise !== now.document.totals.total.paise) throw refuse('total_changed');
      } else {
        if (now.state === 'replaced') throw refuse('replaced');
        if (now.answers.filter((a) => a.kind === 'change').length >= CHANGES_MAX)
          throw refuse('too_many_changes');
      }
      await tx.execute(sql`
        INSERT INTO firm_proposal_answers (project_id, version, share_id, kind, fingerprint, name, note)
        VALUES (${link.project_id}, ${link.version}, ${link.id}, ${b.kind}, ${b.fingerprint},
                ${b.name}, ${b.kind === 'change' ? b.note : null})`);
      if (b.kind === 'approved') {
        await tx.execute(sql`
          UPDATE project_estimates SET status = 'superseded'
           WHERE project_id = ${link.project_id} AND status = 'accepted'
             AND ${sameRoom(link.project_id, link.version)}`);
        await tx.execute(sql`
          UPDATE project_estimates
             SET status = 'accepted', decided_at = now(), decided_by_share_id = ${link.id}
           WHERE ${at}`);
        const [job] = await rowsOf<{ ok: boolean }>(tx, sql`SELECT tatva_link_agreed() AS ok`);
        // A job that was closed meanwhile takes no yes.
        if (!job?.ok) throw refuse('job_closed');
      }
      return this.view(tx, link);
    });
  }
}

/** Everything a client reads, but not what happens to it afterwards (its status, its answers). */
export function fingerprint(content: ProposalContent, d: QuoteDocument): string {
  return createHash('sha256')
    .update(
      canonicalJson({
        content,
        quote: {
          version: d.version,
          quote_number: d.quote_number,
          sent_on: d.sent_on,
          valid_until: d.valid_until,
          business: d.business,
          rooms: d.rooms,
          totals: d.totals,
          tax_rows: d.tax_rows,
          payment_terms: d.payment_terms,
          terms: d.terms,
          payment_instructions: d.payment_instructions,
        },
      }),
    )
    .digest('hex');
}

function stateOf(k: Kept, d: QuoteDocument): ProposalState {
  if (fingerprint(k.content, d) !== k.fingerprint) return 'broken';
  if (d.status === 'accepted') return 'agreed';
  if (d.status === 'sent') return d.expired ? 'expired' : 'open';
  return 'replaced';
}
const agreedOnce = (k: Kept) => k.recorded || k.answers.some((a) => a.kind === 'approved');

function difference(
  was: Kept,
  from_total: ProposalDifference['from_total'],
  now: ProposalContent,
  to_total: ProposalDifference['to_total'],
): ProposalDifference {
  return {
    version: was.version,
    ...proposalChanges(was.content, now),
    from_total,
    to_total,
    difference: money(to_total.paise - from_total.paise),
  };
}
