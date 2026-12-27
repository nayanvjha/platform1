import { Inject, Injectable } from '@nestjs/common';
import {
  CLIENT_FEATURE,
  PORTFOLIO_CONSENT_LIST_MAX,
  PORTFOLIO_CONSENT_WORDING_VERSION,
  portfolioConsentAgreement,
  type PortfolioConsentDecision,
  type PortfolioConsentDetail,
  type PortfolioConsentImage,
  type PortfolioConsentList,
  type PortfolioConsentOwn,
  type PortfolioConsentOwnList,
  type PortfolioConsentRequestInput,
  type PortfolioConsentStatus,
  type PortfolioConsentWaitingList,
} from '@tatva/contracts';
import { type DbHandle, schema } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { clientHasFeature } from '../../common/request-context';
import { FeedOrderRefresh } from '../../common/jobs/feed-order-refresh';
import { DB, STORAGE } from '../../infra/infra.module';
import { NTF } from '../notifications/catalogue';
import { NotificationService } from '../notifications/notification.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { consentContentSha256, consentFactsFor, contentFactsOf } from './consent-rules';
import { ASK_AGAIN_DAYS } from './import-rules';
import { imageFacts, PortfolioViews, type LoadedProject, type Runner } from './portfolio-views';
import { imageReady } from './rules';

const UNIQUE_VIOLATION = '23505';
/** Asks for one portfolio project and one homeowner in a day, cancelled ones included. */
const ASKS_PER_DAY = 3;
/** Job states in which the work was agreed, so there is something real to show. */
const ASKABLE_JOB_STATES = new Set(['active', 'handover', 'closed']);

type ConsentRow = typeof schema.portfolioConsents.$inferSelect;

const invalid = (rule: string) => new ApiError('INVALID_STATE', { rule });
const iso = (d: Date | null) => (d ? d.toISOString() : null);

function pgCode(err: unknown): string | undefined {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code ?? e?.cause?.code;
}

/**
 * P2.6 design parity (screens 092 and 093): portfolio consent. A professional asks the homeowner of
 * one of their jobs; the homeowner agrees, declines, or withdraws an earlier agreement, which hides
 * the project at once. Every route answers NOT_FOUND while `features.portfolio_consent` is off.
 *
 * State lives in `portfolio_consents`; each act also appends a `portfolio_consent_events` row (the
 * proof, append-only for every application role) and an audit row. Only the homeowner of the job
 * ever reads a request's photos, through 5-minute signed links to ready images only.
 */
@Injectable()
export class PortfolioConsentService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    @Inject(STORAGE) private readonly storage: Storage,
    private readonly views: PortfolioViews,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly feedOrder: FeedOrderRefresh,
  ) {}

  private async isOn(): Promise<boolean> {
    const flag = await this.settings.get(
      SETTING.portfolioConsentFeatures.key,
      SETTING.portfolioConsentFeatures.schema,
    );
    return flag.enabled;
  }

  /**
   * The switch gates only the ways in: asking and agreeing. Reading, taking a request back,
   * declining and withdrawing stay open with the switch off, so turning it off never strands a
   * homeowner's agreement on a published project or a professional's unanswered request.
   */
  private async assertOn(): Promise<void> {
    if (!(await this.isOn())) throw new ApiError('NOT_FOUND');
  }

  // -------------------------------------------------------------------------------------------
  // The professional's side

  async listOwn(actor: UserActor, portfolioProjectId: string): Promise<PortfolioConsentOwnList> {
    const pro = await this.views.professional(actor.userId);
    const lp = await this.views.load(pro, portfolioProjectId, this.db.db);
    const current = consentContentSha256(contentFactsOf(lp));
    const rows = (await this.db.db.execute(sql`
      SELECT c.*, p.title AS project_title
        FROM portfolio_consents c LEFT JOIN projects p ON p.id = c.project_id
       WHERE c.portfolio_project_id = ${lp.project.id} AND c.professional_id = ${pro.id}
       ORDER BY c.requested_at DESC, c.id DESC
       LIMIT ${PORTFOLIO_CONSENT_LIST_MAX}`)) as unknown as RawConsentRow[];
    return { data: rows.map((r) => toOwn(fromRaw(r), r.project_title, current)) };
  }

  /** Every project of mine whose client has the request and has not answered, newest first. */
  async waiting(actor: UserActor): Promise<PortfolioConsentWaitingList> {
    const pro = await this.views.professional(actor.userId);
    const rows = await this.db.db
      .select()
      .from(schema.portfolioConsents)
      .where(
        and(
          eq(schema.portfolioConsents.professionalId, pro.id),
          eq(schema.portfolioConsents.status, 'pending'),
        ),
      )
      .orderBy(desc(schema.portfolioConsents.requestedAt))
      .limit(PORTFOLIO_CONSENT_LIST_MAX);
    if (rows.length === 0) return { data: [] };
    const mine = new Map(
      (await this.views.loadAll(pro.id, this.db.db)).map((lp) => [lp.project.id, lp]),
    );
    return {
      data: rows.flatMap((r) => {
        const lp = r.portfolioProjectId ? mine.get(r.portfolioProjectId) : undefined;
        // Edited since: the client can no longer agree to it, so nobody is being waited for.
        return lp && consentContentSha256(contentFactsOf(lp)) === r.contentSha256
          ? [{ portfolio_project_id: lp.project.id, requested_at: r.requestedAt.toISOString() }]
          : [];
      }),
    };
  }

  async request(
    actor: UserActor,
    portfolioProjectId: string,
    body: PortfolioConsentRequestInput,
  ): Promise<PortfolioConsentOwn> {
    await this.assertOn();
    try {
      return await this.db.db.transaction(async (tx) => {
        const pro = await this.views.professional(actor.userId, tx);
        const lp = await this.views.load(pro, portfolioProjectId, tx, 'update');
        const [job] = (await tx.execute(sql`
          SELECT p.id, p.homeowner_user_id, p.status::text AS status, p.title, u.status::text AS homeowner_status
            FROM projects p JOIN users u ON u.id = p.homeowner_user_id
           WHERE p.id = ${body.project_id} AND p.professional_id = ${pro.id}`)) as unknown as {
          id: string;
          homeowner_user_id: string;
          status: string;
          title: string;
          homeowner_status: string;
        }[];
        // Another professional's job, or no such job: the same 404 as a missing portfolio project.
        if (!job) throw new ApiError('NOT_FOUND');
        // HZ-04: a project imported from a job is asked about that job only.
        if (lp.project.sourceJobId !== null && lp.project.sourceJobId !== job.id) {
          throw invalid('wrong_job');
        }
        if (!ASKABLE_JOB_STATES.has(job.status)) throw invalid('project_not_started');
        const [blocked] = (await tx.execute(sql`
          SELECT 1 AS b FROM blocks
           WHERE (blocker_user_id = ${actor.userId} AND blocked_user_id = ${job.homeowner_user_id})
              OR (blocker_user_id = ${job.homeowner_user_id} AND blocked_user_id = ${actor.userId})
           LIMIT 1`)) as unknown as unknown[];
        // A blocked pair and an erased homeowner read the same, so neither is revealed.
        if (blocked || job.homeowner_status !== 'active') throw invalid('homeowner_unavailable');
        // Every photo must be ready: the homeowner sees ready photos only, and agrees to all of them.
        if (lp.images.length === 0 || !lp.images.every((li) => imageReady(imageFacts(li)))) {
          throw invalid('images_not_ready');
        }
        const hash = consentContentSha256(contentFactsOf(lp));
        const [open] = await tx
          .select()
          .from(schema.portfolioConsents)
          .where(
            and(
              eq(schema.portfolioConsents.portfolioProjectId, lp.project.id),
              sql`${schema.portfolioConsents.status} IN ('pending', 'granted')`,
            ),
          )
          .for('update');
        // An agreement to words or photos the project no longer shows covers nothing: asking
        // again replaces it (kept, cancelled as superseded). Anything else open: one at a time.
        if (open && !(open.status === 'granted' && open.contentSha256 !== hash)) {
          throw invalid('already_asked');
        }
        if (open) {
          const [superseded] = await tx
            .update(schema.portfolioConsents)
            .set({ status: 'cancelled', cancelledAt: new Date(), cancelReason: 'superseded' })
            .where(eq(schema.portfolioConsents.id, open.id))
            .returning();
          await this.proof(tx, superseded!, 'cancelled', actor.userId);
        }
        // HZ-04: by job, so importing the job again is not a way to ask again.
        if (lp.project.sourceJobId !== null) {
          const [declined] = (await tx.execute(sql`
            SELECT 1 AS x FROM portfolio_consents
             WHERE project_id = ${job.id} AND homeowner_user_id = ${job.homeowner_user_id}
               AND status = 'declined'
               AND declined_at > now() - make_interval(days => ${ASK_AGAIN_DAYS}) LIMIT 1`)) as unknown as unknown[];
          if (declined) throw invalid('declined_recently');
        }
        const [count] = (await tx.execute(sql`
          SELECT count(*)::int AS n FROM portfolio_consents
           WHERE portfolio_project_id = ${lp.project.id} AND homeowner_user_id = ${job.homeowner_user_id}
             AND requested_at > now() - interval '1 day'`)) as unknown as { n: number }[];
        if ((count?.n ?? 0) >= ASKS_PER_DAY) throw invalid('too_many_requests');

        const [row] = await tx
          .insert(schema.portfolioConsents)
          .values({
            portfolioProjectId: lp.project.id,
            projectId: job.id,
            professionalId: pro.id,
            homeownerUserId: job.homeowner_user_id,
            wordingVersion: PORTFOLIO_CONSENT_WORDING_VERSION,
            imageIds: lp.images.map((li) => li.image.id),
            contentSha256: hash,
          })
          .returning();
        await this.proof(tx, row!, 'requested', actor.userId);
        await this.audit.write(tx, {
          actor: { actorType: 'user', actorId: actor.userId },
          action: 'portfolio_consent.requested',
          entityType: 'portfolio_consent',
          entityId: row!.id,
          after: { portfolio_project_id: lp.project.id, project_id: job.id },
        });
        await this.notifications.emit(tx, {
          userId: job.homeowner_user_id,
          copy: NTF.portfolioConsentRequested(pro.displayName, row!.id),
          entity: { type: 'portfolio_consent', id: row!.id },
          dedupeKey: `ntf68:${row!.id}`,
          actorUserId: actor.userId,
        });
        return toOwn(row!, job.title, hash);
      });
    } catch (err) {
      // Two asks at once: the open-request index lets one through.
      if (pgCode(err) === UNIQUE_VIOLATION) throw invalid('already_asked');
      throw err;
    }
  }

  async cancel(
    actor: UserActor,
    portfolioProjectId: string,
    requestId: string,
  ): Promise<PortfolioConsentOwn> {
    return this.db.db.transaction(async (tx) => {
      const pro = await this.views.professional(actor.userId, tx);
      const lp = await this.views.load(pro, portfolioProjectId, tx, 'update');
      const [row] = await tx
        .select()
        .from(schema.portfolioConsents)
        .where(
          and(
            eq(schema.portfolioConsents.id, requestId),
            eq(schema.portfolioConsents.portfolioProjectId, lp.project.id),
            eq(schema.portfolioConsents.professionalId, pro.id),
          ),
        )
        .for('update');
      if (!row) throw new ApiError('NOT_FOUND');
      if (row.status !== 'pending') throw invalid('already_answered');
      const [updated] = await tx
        .update(schema.portfolioConsents)
        .set({ status: 'cancelled', cancelledAt: new Date(), cancelReason: 'professional' })
        .where(eq(schema.portfolioConsents.id, row.id))
        .returning();
      await this.proof(tx, updated!, 'cancelled', actor.userId);
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: 'portfolio_consent.cancelled',
        entityType: 'portfolio_consent',
        entityId: row.id,
      });
      const [job] = row.projectId
        ? ((await tx.execute(
            sql`SELECT title FROM projects WHERE id = ${row.projectId}`,
          )) as unknown as {
            title: string;
          }[])
        : [];
      return toOwn(updated!, job?.title ?? null, consentContentSha256(contentFactsOf(lp)));
    });
  }

  // -------------------------------------------------------------------------------------------
  // The homeowner's side

  async listMine(actor: UserActor): Promise<PortfolioConsentList> {
    const rows = (await this.db.db.execute(sql`
      SELECT c.id, c.status, c.requested_at, pr.display_name,
             CASE WHEN pp.deleted_at IS NULL THEN pp.title END AS title
        FROM portfolio_consents c
        JOIN professionals pr ON pr.id = c.professional_id
        LEFT JOIN portfolio_projects pp ON pp.id = c.portfolio_project_id
       WHERE c.homeowner_user_id = ${actor.userId} AND c.status <> 'cancelled'
       ORDER BY c.requested_at DESC, c.id DESC
       LIMIT ${PORTFOLIO_CONSENT_LIST_MAX}`)) as unknown as {
      id: string;
      status: PortfolioConsentStatus;
      requested_at: string | Date;
      display_name: string;
      title: string | null;
    }[];
    return {
      data: rows.map((r) => ({
        id: r.id,
        status: r.status,
        professional_name: r.display_name,
        title: r.title,
        requested_at: new Date(r.requested_at).toISOString(),
      })),
    };
  }

  async getMine(actor: UserActor, id: string): Promise<PortfolioConsentDetail> {
    const row = await this.mine(this.db.db, actor.userId, id);
    return this.detail(this.db.db, actor, row, await this.isOn());
  }

  async decide(
    actor: UserActor,
    id: string,
    body: PortfolioConsentDecision,
  ): Promise<PortfolioConsentDetail> {
    if (body.decision === 'grant') await this.assertOn();
    const on = await this.isOn();
    let hidden = false;
    const result = await this.db.db.transaction(async (tx) => {
      // One lock order everywhere, as asking and taking back do: the project, then the consent. The
      // first read only finds the project; the answer is checked on the locked row.
      const { portfolioProjectId } = await this.mine(tx, actor.userId, id);
      if (portfolioProjectId) {
        await tx.execute(
          sql`SELECT 1 FROM portfolio_projects WHERE id = ${portfolioProjectId} FOR UPDATE`,
        );
      }
      const row = await this.mine(tx, actor.userId, id, true);
      const now = new Date();
      let updated: ConsentRow;
      if (body.decision === 'grant') {
        // Agreeing needs an active account; declining and withdrawing never wait on standing.
        if (actor.status !== 'active') throw invalid('account_not_active');
        if (row.status !== 'pending') throw invalid('not_pending');
        if (body.wording_version !== PORTFOLIO_CONSENT_WORDING_VERSION) {
          throw invalid('wording_changed');
        }
        const lp = await this.loadedFor(tx, row, true);
        if (!lp || consentContentSha256(contentFactsOf(lp)) !== row.contentSha256) {
          throw invalid('content_changed');
        }
        // This app cannot show everything the agreement covers: agree on the web or a newer app.
        if (!consentFactsFor(clientHasFeature(CLIENT_FEATURE.consentFacts), lp.project).complete) {
          throw invalid('app_update_needed');
        }
        [updated] = (await tx
          .update(schema.portfolioConsents)
          .set({ status: 'granted', grantedAt: now, wordingVersion: body.wording_version })
          .where(eq(schema.portfolioConsents.id, row.id))
          .returning()) as [ConsentRow];
        await this.proof(tx, updated, 'given', actor.userId);
      } else if (body.decision === 'decline') {
        if (row.status !== 'pending') throw invalid('not_pending');
        [updated] = (await tx
          .update(schema.portfolioConsents)
          .set({ status: 'declined', declinedAt: now })
          .where(eq(schema.portfolioConsents.id, row.id))
          .returning()) as [ConsentRow];
        await this.proof(tx, updated, 'declined', actor.userId);
        hidden = await hidePortfolioProject(tx, row.portfolioProjectId, actor.userId, this.audit);
      } else {
        if (row.status !== 'granted') throw invalid('not_granted');
        [updated] = (await tx
          .update(schema.portfolioConsents)
          .set({ status: 'revoked', revokedAt: now, revokeReason: 'homeowner' })
          .where(eq(schema.portfolioConsents.id, row.id))
          .returning()) as [ConsentRow];
        await this.proof(tx, updated, 'withdrawn', actor.userId);
        hidden = await hidePortfolioProject(tx, row.portfolioProjectId, actor.userId, this.audit);
      }
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: `portfolio_consent.${updated.status}`,
        entityType: 'portfolio_consent',
        entityId: row.id,
        before: { status: row.status },
        after: { status: updated.status, wording_version: updated.wordingVersion },
      });
      return this.detail(tx, actor, updated, on);
    });
    // J-23: an unpublish changes the Ideas order keys; one debounced refresh after commit.
    if (hidden) await this.feedOrder.request();
    return result;
  }

  // -------------------------------------------------------------------------------------------

  private async mine(runner: Runner, userId: string, id: string, lock = false) {
    const query = runner
      .select()
      .from(schema.portfolioConsents)
      .where(
        and(
          eq(schema.portfolioConsents.id, id),
          eq(schema.portfolioConsents.homeownerUserId, userId),
        ),
      );
    const [row] = lock ? await query.for('update') : await query;
    if (!row) throw new ApiError('NOT_FOUND');
    return row;
  }

  /** The portfolio project of a request with its images, or null when it is gone or deleted. */
  private async loadedFor(
    runner: Runner,
    row: ConsentRow,
    lock = false,
  ): Promise<LoadedProject | null> {
    if (!row.portfolioProjectId) return null;
    const [pro] = await runner
      .select()
      .from(schema.professionals)
      .where(eq(schema.professionals.id, row.professionalId));
    if (!pro) return null;
    try {
      return await this.views.load(pro, row.portfolioProjectId, runner, lock ? 'update' : null);
    } catch (err) {
      if (err instanceof ApiError) return null;
      throw err;
    }
  }

  private async detail(
    runner: Runner,
    actor: UserActor,
    row: ConsentRow,
    on: boolean,
  ): Promise<PortfolioConsentDetail> {
    const [pro] = await runner
      .select({ displayName: schema.professionals.displayName })
      .from(schema.professionals)
      .where(eq(schema.professionals.id, row.professionalId));
    const name = pro?.displayName ?? 'Former member';
    const lp = await this.loadedFor(runner, row);
    const current = lp ? consentContentSha256(contentFactsOf(lp)) === row.contentSha256 : false;
    let content: PortfolioConsentDetail['content'] = null;
    let complete = true;
    if (lp && current) {
      const p = lp.project;
      const locality = p.localityId
        ? ((
            (await runner.execute(
              sql`SELECT name FROM localities WHERE id = ${p.localityId}`,
            )) as unknown as { name: string }[]
          )[0]?.name ?? null)
        : null;
      const images: PortfolioConsentImage[] = [];
      for (const li of lp.images) {
        if (!imageReady(imageFacts(li))) continue;
        images.push({
          id: li.image.id,
          thumb_url: await this.sign(li.file.variants?.thumb),
          display_url: await this.sign(li.file.variants?.display),
          caption: li.image.caption,
        });
      }
      const shown = consentFactsFor(clientHasFeature(CLIENT_FEATURE.consentFacts), p);
      complete = shown.complete;
      content = {
        title: p.title,
        room_type: p.roomType ?? null,
        year: p.year,
        locality,
        description: shown.description,
        ai_edited: p.aiEdited,
        images,
        ...shown.fields,
      };
    }
    const pending = row.status === 'pending';
    return {
      id: row.id,
      status: row.status as PortfolioConsentStatus,
      professional_name: name,
      content,
      agreement: {
        version: PORTFOLIO_CONSENT_WORDING_VERSION,
        text: portfolioConsentAgreement(name),
      },
      can: {
        grant: on && pending && content !== null && complete && actor.status === 'active',
        decline: pending,
        withdraw: row.status === 'granted',
      },
      requested_at: row.requestedAt.toISOString(),
      granted_at: iso(row.grantedAt),
      declined_at: iso(row.declinedAt),
      revoked_at: iso(row.revokedAt),
      cancelled_at: iso(row.cancelledAt),
    };
  }

  private async proof(
    tx: Tx,
    row: ConsentRow,
    action: 'requested' | 'given' | 'declined' | 'withdrawn' | 'cancelled',
    actorUserId: string,
  ): Promise<void> {
    await tx.insert(schema.portfolioConsentEvents).values({
      consentId: row.id,
      action,
      actorUserId,
      wordingVersion: row.wordingVersion,
      contentSha256: row.contentSha256,
      channel: 'app',
    });
  }

  private async sign(key: string | undefined): Promise<string | null> {
    if (!key) return null;
    return (await this.storage.signedRead(key, 'image/jpeg')).url;
  }
}

/**
 * Hides a published portfolio project after a decline or a withdrawal ("which hides it"). A draft
 * or an already hidden project is left as it is. True when the status changed.
 */
export async function hidePortfolioProject(
  tx: Tx,
  portfolioProjectId: string | null,
  actorUserId: string | null,
  audit: AuditService,
): Promise<boolean> {
  if (!portfolioProjectId) return false;
  // Wait for a publish in flight: an UPDATE alone would not see its row as published yet and
  // would skip it. The next statement reads what that publish committed.
  await tx.execute(
    sql`SELECT 1 FROM portfolio_projects WHERE id = ${portfolioProjectId} FOR UPDATE`,
  );
  const hidden = (await tx.execute(sql`
    UPDATE portfolio_projects SET status = 'hidden'
     WHERE id = ${portfolioProjectId} AND status = 'published'
     RETURNING id`)) as unknown as { id: string }[];
  if (hidden.length === 0) return false;
  await audit.write(tx, {
    actor: actorUserId
      ? { actorType: 'user', actorId: actorUserId }
      : { actorType: 'system' as const },
    action: 'portfolio.hidden_by_consent',
    entityType: 'portfolio_project',
    entityId: portfolioProjectId,
    before: { status: 'published' },
    after: { status: 'hidden' },
  });
  return true;
}

interface RawConsentRow {
  id: string;
  portfolio_project_id: string | null;
  project_id: string | null;
  professional_id: string;
  homeowner_user_id: string;
  status: string;
  wording_version: string;
  image_ids: string[];
  content_sha256: string;
  requested_at: string | Date;
  granted_at: string | Date | null;
  declined_at: string | Date | null;
  revoked_at: string | Date | null;
  revoke_reason: string | null;
  cancelled_at: string | Date | null;
  cancel_reason: string | null;
  project_title: string | null;
}

const toDate = (v: string | Date | null) => (v === null ? null : new Date(v));

function fromRaw(r: RawConsentRow): ConsentRow {
  return {
    id: r.id,
    portfolioProjectId: r.portfolio_project_id,
    projectId: r.project_id,
    professionalId: r.professional_id,
    homeownerUserId: r.homeowner_user_id,
    status: r.status,
    wordingVersion: r.wording_version,
    imageIds: r.image_ids,
    contentSha256: r.content_sha256,
    requestedAt: new Date(r.requested_at),
    grantedAt: toDate(r.granted_at),
    declinedAt: toDate(r.declined_at),
    revokedAt: toDate(r.revoked_at),
    revokeReason: r.revoke_reason,
    cancelledAt: toDate(r.cancelled_at),
    cancelReason: r.cancel_reason,
  };
}

function toOwn(
  row: ConsentRow,
  projectTitle: string | null,
  currentSha256: string,
): PortfolioConsentOwn {
  return {
    id: row.id,
    portfolio_project_id: row.portfolioProjectId!,
    project_id: row.projectId,
    project_title: projectTitle,
    status: row.status as PortfolioConsentStatus,
    content_current: row.contentSha256 === currentSha256,
    requested_at: row.requestedAt.toISOString(),
    granted_at: iso(row.grantedAt),
    declined_at: iso(row.declinedAt),
    revoked_at: iso(row.revokedAt),
    cancelled_at: iso(row.cancelledAt),
  };
}
