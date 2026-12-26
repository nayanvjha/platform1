import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  CLIENT_FEATURE,
  REVIEW_EDIT_DAYS,
  REVIEW_LINK_DAYS,
  REVIEWS_PAGE_SIZE,
  type AdminJobReview,
  type AdminJobReviewList,
  type DisputeReview,
  type EditReview,
  type JobReview,
  type JobReviewState,
  type ProfessionalReviewPage,
  type PublicReview,
  type ReplyReview,
  type ReviewAnswers,
  type ReviewDecision,
  type ReviewDisputeReason,
  type ReviewRequestCreated,
  type ReviewRequestView,
  type WriteReview,
} from '@tatva/contracts';
import { screenPublic } from '@tatva/core';
import { type DbHandle, professionalCompleteSql, professionalPublicSql } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { Actor } from '../../common/access/access.guard';
import type { StaffActor, UserActor } from '../../common/access/current-user.decorator';
import { NotificationService } from '../notifications/notification.service';
import { NTF } from '../notifications/catalogue';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { clientHasFeature } from '../../common/request-context';
import { notBlockedSql } from '../discovery/blocked-sql';
import { DB } from '../../infra/infra.module';
import { andNotReported } from '../safety/reported-sql';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { authorLabel, computeStats, summaryOf, type StoredStats } from './aggregate';

const DAY_MS = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REVIEWABLE = new Set(['handover', 'closed']);
const iso = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

/** AC-6: a review and its answer are public, so they may not say how to reach or find anybody. */
function assertPublicWords(...texts: (string | null | undefined)[]): void {
  for (const t of texts) if (t && screenPublic(t) !== null) throw new ApiError('BLOCKED_TEXT');
}

type Runner = DbHandle['db'] | Tx;

interface JobRow {
  id: string;
  title: string;
  status: string;
  homeowner_user_id: string;
  professional_id: string;
  pro_user_id: string;
  pro_name: string;
}

interface ReviewRow {
  id: string;
  professional_id: string;
  project_id: string;
  author_user_id: string;
  rating: number;
  title: string | null;
  body: string;
  answers: ReviewAnswers;
  status: 'published' | 'held' | 'removed';
  status_reason: string | null;
  reply_body: string | null;
  replied_at: string | null;
  created_at: string;
  edited_at: string | null;
  author_name: string | null;
  author_status: string;
  city: string | null;
}

const REVIEW_SELECT = `
  r.id, r.professional_id, r.project_id, r.author_user_id, r.rating, r.title, r.body, r.answers,
  r.status, r.status_reason, r.reply_body, ${iso('r.replied_at')} AS replied_at,
  ${iso('r.created_at')} AS created_at, ${iso('r.edited_at')} AS edited_at,
  u.name AS author_name, u.status::text AS author_status, l.name AS city`;
const REVIEW_FROM = `
  FROM professional_reviews r
  JOIN users u ON u.id = r.author_user_id
  JOIN projects p ON p.id = r.project_id
  JOIN conversations c ON c.id = p.conversation_id
  LEFT JOIN localities l ON l.id = c.locality_id AND l.active`;

function toPublic(r: ReviewRow): PublicReview {
  return {
    id: r.id,
    rating: r.rating,
    title: r.title,
    body: r.body,
    answers: r.answers ?? {},
    author_label: authorLabel(r.author_name, r.author_status),
    city: r.city,
    verified_job: true,
    created_at: r.created_at,
    edited_at: r.edited_at,
    reply: r.reply_body && r.replied_at ? { body: r.reply_body, replied_at: r.replied_at } : null,
  };
}

/**
 * HZ-05: reviews tied to a real job. Every write checks the job, its status and who is asking, inside
 * one transaction with its audit row; any publish, hold or remove recomputes the professional's stored
 * numbers in the same transaction. Every route answers 404 while `features.mvx_reviews` is off.
 */
@Injectable()
export class ReviewsService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
  ) {}

  private async assertOn(): Promise<void> {
    const s = SETTING.mvxReviewsFeatures;
    if (!(await this.settings.get(s.key, s.schema)).enabled) throw new ApiError('NOT_FOUND');
  }

  // ------------------------------------------------------------------------------------------
  // The job's two people

  async jobState(actor: UserActor, projectId: string): Promise<JobReviewState> {
    await this.assertOn();
    const job = await this.jobFor(actor, projectId, this.db.db);
    const role = job.homeowner_user_id === actor.userId ? 'homeowner' : 'professional';
    const review = await this.reviewOfJob(job.id, this.db.db);
    return {
      role,
      eligible: REVIEWABLE.has(job.status),
      review: review ? await this.toJobReview(review, role, this.db.db) : null,
    };
  }

  /** The professional's one-time link for the job's homeowner (shown once; stored hashed). */
  async request(actor: UserActor, projectId: string): Promise<ReviewRequestCreated> {
    await this.assertOn();
    return this.db.db.transaction(async (tx) => {
      const job = await this.jobFor(actor, projectId, tx, true);
      if (job.pro_user_id !== actor.userId) {
        throw new ApiError('FORBIDDEN', { rule: 'not_job_professional' });
      }
      if (!REVIEWABLE.has(job.status)) throw invalid('job_not_handed_over');
      if (await this.reviewOfJob(job.id, tx)) throw invalid('already_reviewed');
      const [recent] = (await tx.execute(sql`
        SELECT count(*)::int AS n FROM review_requests
         WHERE project_id = ${job.id} AND created_at > now() - interval '1 day'`)) as unknown as {
        n: number;
      }[];
      if ((recent?.n ?? 0) >= 5) throw new ApiError('RATE_LIMITED', { rule: 'review_requests' });
      const token = randomBytes(24).toString('base64url');
      const expires = new Date(Date.now() + REVIEW_LINK_DAYS * DAY_MS);
      await tx.execute(sql`
        INSERT INTO review_requests (project_id, token_hash, expires_at)
        VALUES (${job.id}, ${hashToken(token)}, ${expires.toISOString()})`);
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: 'review.requested',
        entityType: 'project',
        entityId: job.id,
      });
      return { token, expires_at: expires.toISOString() };
    });
  }

  /** The homeowner opens a link: only the job's homeowner, only while it is unused and in date. */
  async openRequest(actor: UserActor, token: string): Promise<ReviewRequestView> {
    await this.assertOn();
    const [req] = (await this.db.db.execute(sql`
      SELECT rr.project_id, rr.used_at IS NOT NULL AS used, rr.expires_at < now() AS expired
        FROM review_requests rr WHERE rr.token_hash = ${hashToken(token)}`)) as unknown as {
      project_id: string;
      used: boolean;
      expired: boolean;
    }[];
    if (!req) throw new ApiError('NOT_FOUND');
    const job = await this.jobRow(req.project_id, this.db.db);
    if (!job || job.homeowner_user_id !== actor.userId) {
      throw new ApiError('FORBIDDEN', { rule: 'not_job_homeowner' });
    }
    const already = (await this.reviewOfJob(job.id, this.db.db)) !== null;
    if ((req.used || req.expired) && !already) throw invalid('link_expired');
    return {
      project_id: job.id,
      project_title: job.title,
      professional_name: job.pro_name,
      already_reviewed: already,
    };
  }

  async write(actor: UserActor, projectId: string, body: WriteReview): Promise<JobReview> {
    await this.assertOn();
    assertPublicWords(body.title, body.body);
    return this.db.db.transaction(async (tx) => {
      const job = await this.jobFor(actor, projectId, tx, true);
      if (job.homeowner_user_id !== actor.userId) {
        throw new ApiError('FORBIDDEN', { rule: 'not_job_homeowner' });
      }
      if (!REVIEWABLE.has(job.status)) throw invalid('job_not_handed_over');
      if (await this.reviewOfJob(job.id, tx)) throw invalid('already_reviewed');
      if (body.request_token) {
        const used = (await tx.execute(sql`
          UPDATE review_requests SET used_at = now()
           WHERE token_hash = ${hashToken(body.request_token)} AND project_id = ${job.id}
             AND used_at IS NULL AND expires_at > now()
          RETURNING id`)) as unknown as unknown[];
        if (used.length === 0) throw invalid('link_expired');
      }
      const [row] = (await tx.execute(sql`
        INSERT INTO professional_reviews (professional_id, project_id, author_user_id, rating, title, body, answers)
        VALUES (${job.professional_id}, ${job.id}, ${actor.userId}, ${body.rating}, ${body.title ?? null},
                ${body.body}, ${JSON.stringify(body.answers ?? {})}::jsonb)
        RETURNING id`)) as unknown as { id: string }[];
      await this.recompute(tx, job.professional_id);
      // NTF-60: the professional hears that a review exists, never what it says.
      await this.notifications.emit(tx, {
        userId: job.pro_user_id,
        actorUserId: actor.userId,
        copy: NTF.reviewReceived(job.title, job.id),
        entity: { type: 'project', id: job.id },
        dedupeKey: `ntf60:${row!.id}`,
      });
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: 'review.created',
        entityType: 'professional_review',
        entityId: row!.id,
        after: { project_id: job.id, rating: body.rating },
      });
      return this.toJobReview((await this.reviewById(row!.id, tx))!, 'homeowner', tx);
    });
  }

  async edit(actor: UserActor, reviewId: string, body: EditReview): Promise<JobReview> {
    await this.assertOn();
    assertPublicWords(body.title, body.body);
    return this.db.db.transaction(async (tx) => {
      const r = await this.reviewById(reviewId, tx, true);
      if (!r || r.author_user_id !== actor.userId) throw new ApiError('NOT_FOUND');
      if (r.status === 'removed') throw invalid('review_removed');
      if (Date.now() - new Date(r.created_at).getTime() > REVIEW_EDIT_DAYS * DAY_MS) {
        throw invalid('edit_window_closed');
      }
      await tx.execute(sql`
        INSERT INTO professional_review_edits (review_id, previous_rating, previous_title, previous_body, previous_answers)
        VALUES (${r.id}, ${r.rating}, ${r.title}, ${r.body}, ${JSON.stringify(r.answers ?? {})}::jsonb)`);
      await tx.execute(sql`
        UPDATE professional_reviews
           SET rating = ${body.rating ?? r.rating},
               title = ${body.title !== undefined ? body.title : r.title},
               body = ${body.body ?? r.body},
               answers = ${JSON.stringify(body.answers ?? r.answers ?? {})}::jsonb,
               edited_at = now()
         WHERE id = ${r.id}`);
      await this.recompute(tx, r.professional_id);
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: 'review.edited',
        entityType: 'professional_review',
        entityId: r.id,
        after: { fields: Object.keys(body).sort() },
      });
      return this.toJobReview((await this.reviewById(r.id, tx))!, 'homeowner', tx);
    });
  }

  async reply(actor: UserActor, reviewId: string, body: ReplyReview): Promise<JobReview> {
    await this.assertOn();
    assertPublicWords(body.body);
    return this.db.db.transaction(async (tx) => {
      const r = await this.ownReviewAsPro(actor, reviewId, tx);
      if (r.reply_body) throw invalid('already_replied');
      await tx.execute(sql`
        UPDATE professional_reviews SET reply_body = ${body.body}, replied_at = now() WHERE id = ${r.id}`);
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: 'review.replied',
        entityType: 'professional_review',
        entityId: r.id,
      });
      return this.toJobReview((await this.reviewById(r.id, tx))!, 'professional', tx);
    });
  }

  /** FR-5: the review stays public while pending, unless it holds private data or abuse (held at once). */
  async dispute(actor: UserActor, reviewId: string, body: DisputeReview): Promise<JobReview> {
    await this.assertOn();
    return this.db.db.transaction(async (tx) => {
      const r = await this.ownReviewAsPro(actor, reviewId, tx);
      const [open] = (await tx.execute(sql`
        SELECT 1 AS x FROM review_disputes WHERE review_id = ${r.id} AND status = 'open'`)) as unknown as unknown[];
      if (open) throw invalid('already_disputed');
      await tx.execute(sql`
        INSERT INTO review_disputes (review_id, reason_code, note)
        VALUES (${r.id}, ${body.reason_code}, ${body.note ?? null})`);
      const holdNow = body.reason_code === 'private_data' || body.reason_code === 'abusive';
      if (holdNow && r.status === 'published') {
        await tx.execute(sql`
          UPDATE professional_reviews SET status = 'held', status_reason = ${body.reason_code}
           WHERE id = ${r.id}`);
        await this.recompute(tx, r.professional_id);
      }
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: 'review.disputed',
        entityType: 'professional_review',
        entityId: r.id,
        after: { reason_code: body.reason_code, held: holdNow },
      });
      return this.toJobReview((await this.reviewById(r.id, tx))!, 'professional', tx);
    });
  }

  // ------------------------------------------------------------------------------------------
  // Public

  async publicPage(
    slug: string,
    cursor: string | undefined,
    viewer?: Actor,
  ): Promise<ProfessionalReviewPage> {
    await this.assertOn();
    const s = this.db.sql;
    // The same profile rules as the page it sits on: the completeness gate and blocks.
    const gate = SETTING.mvxProGateFeatures;
    const complete = (await this.settings.get(gate.key, gate.schema)).enabled
      ? professionalCompleteSql('pr')
      : 'true';
    const [pro] = await s<{ id: string }[]>`
      SELECT pr.id FROM professionals pr JOIN users u ON u.id = pr.user_id
       WHERE pr.slug = ${slug} AND ${s.unsafe(professionalPublicSql('pr', 'u'))}
         AND ${s.unsafe(complete)} AND ${notBlockedSql(s, viewer, 'pr.user_id')}`;
    if (!pro) throw new ApiError('NOT_FOUND');
    const after = decodeCursor(cursor);
    const rows = (await this.db.db.execute(sql`
      SELECT ${sql.raw(REVIEW_SELECT)} ${sql.raw(REVIEW_FROM)}
       WHERE r.professional_id = ${pro.id} AND r.status = 'published'
         ${andNotReported(viewer?.kind === 'user' ? viewer.userId : null, 'review', sql`r.id`)}
         ${after ? sql`AND (r.created_at, r.id) < (${after.at}::timestamptz, ${after.id}::uuid)` : sql``}
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT ${REVIEWS_PAGE_SIZE + 1}`)) as unknown as ReviewRow[];
    const page = rows.slice(0, REVIEWS_PAGE_SIZE);
    const last = page.at(-1);
    return {
      summary: summaryOf(await this.stats(pro.id, this.db.db)),
      data: page.map(toPublic),
      next_cursor:
        rows.length > REVIEWS_PAGE_SIZE && last ? encodeCursor(last.created_at, last.id) : null,
    };
  }

  // ------------------------------------------------------------------------------------------
  // Staff

  async adminQueue(): Promise<AdminJobReviewList> {
    await this.assertOn();
    const rows = (await this.db.db.execute(sql`
      SELECT r.id FROM professional_reviews r
       WHERE r.status = 'held'
          OR EXISTS (SELECT 1 FROM review_disputes d WHERE d.review_id = r.id AND d.status = 'open')
       ORDER BY r.updated_at ASC LIMIT 100`)) as unknown as { id: string }[];
    const data: AdminJobReview[] = [];
    for (const r of rows) data.push(await this.adminView(r.id, this.db.db));
    return { data };
  }

  async decide(
    staff: StaffActor,
    reviewId: string,
    body: ReviewDecision,
    reason: string,
  ): Promise<AdminJobReview> {
    await this.assertOn();
    return this.db.db.transaction(async (tx) => {
      const r = await this.reviewById(reviewId, tx, true);
      if (!r) throw new ApiError('NOT_FOUND');
      const status = { publish: 'published', hold: 'held', remove: 'removed' }[body.decision];
      const [openDispute] = (await tx.execute(sql`
        SELECT d.id FROM review_disputes d WHERE d.review_id = ${r.id} AND d.status = 'open'`)) as unknown as {
        id: string;
      }[];
      await tx.execute(sql`
        UPDATE professional_reviews SET status = ${status}, status_reason = ${body.reason_code}
         WHERE id = ${r.id}`);
      await tx.execute(sql`
        UPDATE review_disputes SET status = 'decided', decision = ${body.decision},
               decided_by_staff_id = ${staff.staffId}, decided_at = now()
         WHERE review_id = ${r.id} AND status = 'open'`);
      await this.recompute(tx, r.professional_id);
      await this.notifyDecision(tx, r, body.decision, openDispute?.id ?? null);
      await this.audit.write(tx, {
        actor: { actorType: 'staff', actorId: staff.staffId, reason },
        action: `review.${body.decision}`,
        entityType: 'professional_review',
        entityId: r.id,
        before: { status: r.status },
        after: { status, reason_code: body.reason_code },
      });
      return this.adminView(r.id, tx);
    });
  }

  // ------------------------------------------------------------------------------------------

  /**
   * NTF-61 to the author when staff change where their review stands (FR-7): removed, hidden, or shown
   * again. A decision that changes nothing says nothing. NTF-62 to the professional when a
   * dispute they raised is decided. Fixed lines: no words of the review, no staff note.
   */
  private async notifyDecision(
    tx: Tx,
    r: ReviewRow,
    decision: ReviewDecision['decision'],
    disputeId: string | null,
  ): Promise<void> {
    const [job] = (await tx.execute(sql`
      SELECT p.title, pr.user_id AS pro_user_id
        FROM projects p JOIN professionals pr ON pr.id = p.professional_id
       WHERE p.id = ${r.project_id}`)) as unknown as { title: string; pro_user_id: string }[];
    if (!job) return;
    const next = { publish: 'published', hold: 'held', remove: 'removed' }[decision];
    if (next !== r.status) {
      await this.notifications.emit(tx, {
        userId: r.author_user_id,
        copy: NTF.reviewDecided(decision, job.title, r.project_id),
        entity: { type: 'project', id: r.project_id },
        // The review row is locked, so one change is one notice.
        dedupeKey: `ntf61:${r.id}:${randomUUID()}`,
      });
    }
    if (disputeId) {
      await this.notifications.emit(tx, {
        userId: job.pro_user_id,
        copy: NTF.reviewDisputeDecided(decision, job.title, r.project_id),
        entity: { type: 'project', id: r.project_id },
        dedupeKey: `ntf62:${disputeId}`,
      });
    }
  }

  /** Recomputes the stored numbers from published reviews, inside the caller's transaction. */
  private async recompute(tx: Tx, professionalId: string): Promise<void> {
    const rows = (await tx.execute(sql`
      SELECT rating, answers FROM professional_reviews
       WHERE professional_id = ${professionalId} AND status = 'published'`)) as unknown as {
      rating: number;
      answers: ReviewAnswers;
    }[];
    const s = computeStats(rows);
    await tx.execute(sql`
      INSERT INTO professional_review_stats (professional_id, review_count, rating_avg, distribution, answer_counts, updated_at)
      VALUES (${professionalId}, ${s.reviewCount}, ${s.ratingAvg}, ${JSON.stringify(s.distribution)}::jsonb,
              ${JSON.stringify(s.answerCounts)}::jsonb, now())
      ON CONFLICT (professional_id) DO UPDATE
        SET review_count = EXCLUDED.review_count, rating_avg = EXCLUDED.rating_avg,
            distribution = EXCLUDED.distribution, answer_counts = EXCLUDED.answer_counts, updated_at = now()`);
  }

  private async stats(professionalId: string, runner: Runner): Promise<StoredStats> {
    const [row] = (await runner.execute(sql`
      SELECT review_count, rating_avg::float8 AS rating_avg, distribution, answer_counts
        FROM professional_review_stats WHERE professional_id = ${professionalId}`)) as unknown as {
      review_count: number;
      rating_avg: number | null;
      distribution: StoredStats['distribution'];
      answer_counts: Partial<StoredStats['answerCounts']>;
    }[];
    if (!row) return computeStats([]);
    return {
      reviewCount: row.review_count,
      ratingAvg: row.rating_avg,
      distribution: row.distribution,
      answerCounts: { on_time: 0, on_budget: 0, clean_site: 0, ...row.answer_counts },
    };
  }

  private async jobRow(projectId: string, runner: Runner, lock = false): Promise<JobRow | null> {
    if (!UUID.test(projectId)) return null;
    const [job] = (await runner.execute(sql`
      SELECT p.id, p.title, p.status::text AS status, p.homeowner_user_id, p.professional_id,
             pr.user_id AS pro_user_id, coalesce(pr.business_name, pr.display_name) AS pro_name
        FROM projects p JOIN professionals pr ON pr.id = p.professional_id
       WHERE p.id = ${projectId}
       ${lock ? sql`FOR UPDATE OF p` : sql``}`)) as unknown as JobRow[];
    return job ?? null;
  }

  /** The job, for one of its two people only; anyone else gets the same 404. */
  private async jobFor(
    actor: UserActor,
    projectId: string,
    runner: Runner,
    lock = false,
  ): Promise<JobRow> {
    const job = await this.jobRow(projectId, runner, lock);
    if (!job || (job.homeowner_user_id !== actor.userId && job.pro_user_id !== actor.userId)) {
      throw new ApiError('NOT_FOUND');
    }
    return job;
  }

  private async reviewOfJob(projectId: string, runner: Runner): Promise<ReviewRow | null> {
    const [r] = (await runner.execute(sql`
      SELECT ${sql.raw(REVIEW_SELECT)} ${sql.raw(REVIEW_FROM)} WHERE r.project_id = ${projectId}`)) as unknown as ReviewRow[];
    return r ?? null;
  }

  private async reviewById(id: string, runner: Runner, lock = false): Promise<ReviewRow | null> {
    if (!UUID.test(id)) return null;
    const [r] = (await runner.execute(sql`
      SELECT ${sql.raw(REVIEW_SELECT)} ${sql.raw(REVIEW_FROM)} WHERE r.id = ${id}
      ${lock ? sql`FOR UPDATE OF r` : sql``}`)) as unknown as ReviewRow[];
    return r ?? null;
  }

  private async ownReviewAsPro(actor: UserActor, reviewId: string, tx: Tx): Promise<ReviewRow> {
    const r = await this.reviewById(reviewId, tx, true);
    if (!r) throw new ApiError('NOT_FOUND');
    const [pro] = (await tx.execute(sql`
      SELECT 1 AS x FROM professionals WHERE id = ${r.professional_id} AND user_id = ${actor.userId}`)) as unknown as unknown[];
    if (!pro) throw new ApiError('NOT_FOUND');
    return r;
  }

  private async toJobReview(
    r: ReviewRow,
    role: 'homeowner' | 'professional',
    runner: Runner,
  ): Promise<JobReview> {
    const [d] = (await runner.execute(sql`
      SELECT reason_code, status FROM review_disputes WHERE review_id = ${r.id}
       ORDER BY created_at DESC LIMIT 1`)) as unknown as {
      reason_code: ReviewDisputeReason;
      status: 'open' | 'decided';
    }[];
    const inWindow = Date.now() - new Date(r.created_at).getTime() <= REVIEW_EDIT_DAYS * DAY_MS;
    return {
      ...toPublic(r),
      status: r.status,
      can_edit: role === 'homeowner' && inWindow && r.status !== 'removed',
      can_reply: role === 'professional' && r.reply_body === null && r.status === 'published',
      can_dispute: role === 'professional' && d?.status !== 'open' && r.status !== 'removed',
      dispute: d ? { reason_code: d.reason_code, status: d.status } : null,
    };
  }

  private async adminView(id: string, runner: Runner): Promise<AdminJobReview> {
    const r = await this.reviewById(id, runner);
    if (!r) throw new ApiError('NOT_FOUND');
    const [job] = (await runner.execute(
      sql`SELECT title FROM projects WHERE id = ${r.project_id}`,
    )) as unknown as {
      title: string;
    }[];
    const edits = (await runner.execute(sql`
      SELECT previous_rating, previous_title, previous_body, ${sql.raw(iso('edited_at'))} AS edited_at
        FROM professional_review_edits WHERE review_id = ${r.id} ORDER BY edited_at`)) as unknown as AdminJobReview['edits'];
    const [d] = (await runner.execute(sql`
      SELECT id, reason_code, note, status, ${sql.raw(iso('created_at'))} AS created_at
        FROM review_disputes WHERE review_id = ${r.id} ORDER BY created_at DESC LIMIT 1`)) as unknown as NonNullable<
      AdminJobReview['dispute']
    >[];
    return {
      id: r.id,
      professional_id: r.professional_id,
      project_id: r.project_id,
      project_title: job?.title ?? '',
      rating: r.rating,
      title: r.title,
      body: r.body,
      status: r.status,
      status_reason: r.status_reason,
      created_at: r.created_at,
      edits,
      dispute: d ?? null,
      ...(clientHasFeature(CLIENT_FEATURE.reviewJob)
        ? { job: await this.jobRecord(r.project_id, runner) }
        : {}),
    };
  }

  /** FR-5: the job's dates and milestones, never an amount or a note. */
  private async jobRecord(
    projectId: string,
    runner: Runner,
  ): Promise<NonNullable<AdminJobReview['job']>> {
    const [job] = (await runner.execute(sql`
      SELECT status::text AS status, ${sql.raw(iso('accepted_at'))} AS accepted_at,
             ${sql.raw(iso('closed_at'))} AS closed_at
        FROM projects WHERE id = ${projectId}`)) as unknown as {
      status: string;
      accepted_at: string | null;
      closed_at: string | null;
    }[];
    const milestones = (await runner.execute(sql`
      SELECT title, status, to_char(due_date, 'YYYY-MM-DD') AS due_date,
             ${sql.raw(iso('confirmed_at'))} AS confirmed_at
        FROM project_milestones WHERE project_id = ${projectId} AND status <> 'withdrawn'
       ORDER BY seq LIMIT 50`)) as unknown as NonNullable<AdminJobReview['job']>['milestones'];
    return {
      status: job?.status ?? 'closed',
      accepted_at: job?.accepted_at ?? null,
      closed_at: job?.closed_at ?? null,
      milestones: [...milestones],
    };
  }
}

const invalid = (rule: string) => new ApiError('INVALID_STATE', { rule });

function encodeCursor(at: string, id: string): string {
  return Buffer.from(`${at}|${id}`).toString('base64url');
}

function decodeCursor(cursor: string | undefined): { at: string; id: string } | null {
  if (!cursor) return null;
  const [at, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  if (!at || !id || !UUID.test(id) || Number.isNaN(Date.parse(at))) {
    throw new ApiError('INVALID_CURSOR');
  }
  return { at, id };
}
