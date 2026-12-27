import { Inject, Injectable } from '@nestjs/common';
import type {
  AdminFileLink,
  AdminReviewList,
  AdminReviewQuery,
  DuplicateHint,
  ModerationDecision,
  ModerationDecisionResult,
} from '@tatva/contracts';
import {
  ntf33FileDedupeKey,
  ntf33PortfolioPhotoHidden,
  ntf69DedupeKey,
  ntf69PictureApproved,
  ntf69PictureRefused,
  ntf69ProjectPhotosApproved,
} from '@tatva/core';
import {
  type DbHandle,
  lockWaitingProfessional,
  readyImageSql,
  reopenPortfolioProject,
  schema,
  settleWaitingImage,
  withholdPortfolioImage,
} from '@tatva/db';
import type { Storage } from '@tatva/storage';
import { and, asc, eq, exists, inArray, isNull, min, or, sql } from 'drizzle-orm';
import type { StaffActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { runnerOf, type Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB, STORAGE } from '../../infra/infra.module';
import { rightsHoldStandsSql } from '../safety/removal-sql';
import { declaredAiOf, declaredAiOn } from '../files/declared-ai';
import { NotificationService } from '../notifications/notification.service';
import { ProfessionalsService } from '../professionals/professionals.service';
import { SettingsService } from '../settings/settings.service';

type FileRow = typeof schema.files.$inferSelect;

/**
 * Per-record entitlement of 08 §4.4.3 with the records that exist today (D-P5-11): ops read
 * verification images and held images; support reads held images, never verification files;
 * a super admin reads any file. P7 (D-P7-29): ops also read the cover and portfolio images of a
 * professional who has a verification case, for the ADM-24 public profile preview. Report
 * targets and access grants join with P10 and P14.
 */
/**
 * ARD 13 (D-ARD-20, debt 15): AI image outputs join the queue. Under staff review mode
 * (`MODERATION_PROVIDER = staff_review`) every stored AI image waits here; an automated moderator's
 * flagged ones wait here too.
 */
const REVIEWED = ['cover', 'portfolio', 'ai_output'] as const;
const WAITING = ['pending', 'flagged'] as const;
const REVIEW_PAGE = 100;
/**
 * Two filters are decided after the read (a duplicate hint, what the file says about AI), so they
 * look through the oldest this many waiting images and page what they find.
 */
const SCAN = 1000;
const SCANNED: readonly AdminReviewQuery['filter'][] = ['duplicates', 'declared_ai'];
const REVIEW_PURPOSES = {
  all: REVIEWED,
  duplicates: REVIEWED,
  declared_ai: REVIEWED,
  professionals: ['cover', 'portfolio'],
  ai_designs: ['ai_output'],
} as const;
const PREVIEWED = ['cover', 'portfolio'] as const;
function entitled(staff: StaffActor, file: FileRow, underReview: boolean): boolean {
  if (staff.role === 'super_admin') return true;
  // TC3.5: a content library file is Tatva-held and personal to nobody (owned by the library
  // holder, D-TC-52); every staff role views it on ADM-31, audited with the access reason.
  if (file.purpose === 'library_asset') return true;
  if (staff.role === 'ops' && underReview) return true;
  // Held means waiting for a staff decision: flagged by a moderator or pending review (D-RW-04).
  const held = file.moderationStatus === 'flagged' || file.moderationStatus === 'pending';
  if (staff.role === 'ops') return held || file.purpose === 'verification';
  return held && file.purpose !== 'verification';
}

@Injectable()
export class AdminFilesService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    @Inject(STORAGE) private readonly storage: Storage,
    private readonly audit: AuditService,
    private readonly professionals: ProfessionalsService,
    private readonly notifications: NotificationService,
    private readonly settings: SettingsService,
  ) {}

  async link(staff: StaffActor, id: string, reason: string): Promise<AdminFileLink> {
    const [file] = await this.db.db
      .select()
      .from(schema.files)
      .where(and(eq(schema.files.id, id), isNull(schema.files.deletedAt)));
    // Outside the entitlement, blocked and missing all answer the same 404.
    const underReview =
      file !== undefined &&
      staff.role === 'ops' &&
      ((await this.ownerHasCase(file)) || (await this.reportedPublication(file)));
    if (!file || !entitled(staff, file, underReview) || file.scanStatus === 'blocked') {
      throw new ApiError('NOT_FOUND');
    }
    if (file.scanStatus === 'pending') throw new ApiError('FILE_NOT_READY');
    // Documents are checked at full resolution; held images at display size.
    const key = file.purpose === 'verification' ? file.variants.original : file.variants.display;
    if (!key) throw new ApiError('NOT_FOUND');
    const signed = await this.storage.signedRead(key, 'image/jpeg');
    await this.db.db.transaction((tx) =>
      this.audit.write(tx, {
        actor: { actorType: 'staff', actorId: staff.staffId, reason },
        action: 'file.read_private',
        entityType: 'file',
        entityId: file.id,
        after: { purpose: file.purpose },
      }),
    );
    return {
      url: signed.url,
      expires_at: signed.expiresAt.toISOString(),
      mime: 'image/jpeg',
      width: file.width,
      height: file.height,
    };
  }

  /** PT-10: the Tatva AI picture on a published page that someone reported (it is public, or was). */
  private async reportedPublication(file: FileRow): Promise<boolean> {
    if (file.purpose !== 'ai_output') return false;
    const rows = (await this.db.db.execute(sql`
      SELECT 1 FROM publication_items i
        JOIN reports r ON r.target_type = 'publication'::report_target AND r.target_id = i.publication_id
       WHERE i.item_ref = ${file.id} LIMIT 1`)) as unknown as unknown[];
    return rows.length > 0;
  }

  /** A cover or portfolio image whose owner has a verification case (D-P7-29). */
  private async ownerHasCase(file: FileRow): Promise<boolean> {
    if (!(PREVIEWED as readonly string[]).includes(file.purpose)) return false;
    const [row] = await this.db.db
      .select({ id: schema.verificationCases.id })
      .from(schema.verificationCases)
      .innerJoin(
        schema.professionals,
        eq(schema.professionals.id, schema.verificationCases.professionalId),
      )
      .where(eq(schema.professionals.userId, file.ownerUserId))
      .limit(1);
    return row !== undefined;
  }

  /**
   * The image review queue (D-RW-04): processed cover and portfolio images awaiting a decision.
   * A portfolio photo is listed only while attached to a non-deleted project, with that project's
   * title and status (D-P6-26); uploads never attached are left to J-15 (D-P6-10).
   */
  async reviewQueue(
    query: AdminReviewQuery = { filter: 'all', offset: 0 },
  ): Promise<AdminReviewList> {
    const pi = schema.portfolioImages;
    const pp = schema.portfolioProjects;
    const attached = exists(
      this.db.db
        .select({ one: sql`1` })
        .from(pi)
        .innerJoin(pp, eq(pp.id, pi.projectId))
        .where(and(eq(pi.fileId, schema.files.id), isNull(pp.deletedAt))),
    );
    const waiting = and(
      inArray(schema.files.purpose, [...REVIEW_PURPOSES[query.filter]]),
      inArray(schema.files.moderationStatus, [...WAITING]),
      eq(schema.files.scanStatus, 'clean'),
      isNull(schema.files.deletedAt),
      or(inArray(schema.files.purpose, ['cover', 'ai_output']), attached),
    );
    const scanned = SCANNED.includes(query.filter);
    const rows = await this.db.db
      .select({
        id: schema.files.id,
        purpose: schema.files.purpose,
        moderationStatus: schema.files.moderationStatus,
        ownerUserId: schema.files.ownerUserId,
        ownerName: schema.users.name,
        width: schema.files.width,
        height: schema.files.height,
        createdAt: schema.files.createdAt,
        projectId: pp.id,
        projectTitle: pp.title,
        projectStatus: pp.status,
      })
      .from(schema.files)
      .innerJoin(schema.users, eq(schema.users.id, schema.files.ownerUserId))
      // One file is attached at most once (D-P6-38), so this join adds no rows.
      .leftJoin(pi, eq(pi.fileId, schema.files.id))
      .leftJoin(pp, and(eq(pp.id, pi.projectId), isNull(pp.deletedAt)))
      .where(waiting)
      .orderBy(asc(schema.files.createdAt), asc(schema.files.id))
      .limit(scanned ? SCAN : REVIEW_PAGE)
      .offset(scanned ? 0 : query.offset);
    const total = await this.db.db.$count(schema.files, waiting);
    const declared = (await declaredAiOn(this.settings))
      ? await declaredAiOf(
          this.db,
          rows.map((r) => r.id),
        )
      : null;
    // SMC-07 C: never answer an unfiltered list to someone who asked for the declared pictures.
    if (query.filter === 'declared_ai' && !declared) throw new ApiError('VALIDATION_FAILED');
    const hints = await this.duplicateHints(rows.map((r) => r.id));
    const items = rows.map((r) => ({
      file_id: r.id,
      purpose: r.purpose as (typeof REVIEWED)[number],
      moderation_status: r.moderationStatus as (typeof WAITING)[number],
      owner_user_id: r.ownerUserId,
      owner_name: r.ownerName,
      width: r.width,
      height: r.height,
      created_at: new Date(r.createdAt).toISOString(),
      project:
        r.purpose === 'portfolio' && r.projectId && r.projectTitle && r.projectStatus
          ? { id: r.projectId, title: r.projectTitle, status: r.projectStatus }
          : null,
      duplicate_of: hints.get(r.id) ?? [],
      ...(declared ? { declared_ai: declared.get(r.id) ?? null } : {}),
    }));
    // W1.03: the age of the queue, from the oldest waiting image, whatever part of it is read.
    const [oldest] = await this.db.db
      .select({ at: min(schema.files.createdAt) })
      .from(schema.files)
      .where(waiting);
    const oldest_waiting_at = oldest?.at ? new Date(oldest.at).toISOString() : null;
    if (query.filter === 'duplicates') {
      const dupes = items.filter((i) => i.duplicate_of.length > 0);
      return {
        data: dupes.slice(query.offset, query.offset + REVIEW_PAGE),
        total: dupes.length,
        oldest_waiting_at: dupes[0]?.created_at ?? null,
      };
    }
    if (query.filter === 'declared_ai') {
      const said = items.filter((i) => i.declared_ai);
      return {
        data: said.slice(query.offset, query.offset + REVIEW_PAGE),
        total: said.length,
        oldest_waiting_at: said[0]?.created_at ?? null,
      };
    }
    return { data: items, total, oldest_waiting_at };
  }

  /**
   * MB-6 duplicate hints (prompt 07 section 5.3): `exact` when another clean live file of a
   * different owner has the same sha256 (the A2 rule), `near` when another clean live file is within
   * `media.phash_hamming_max` bits by pHash (`files_phash_idx`, 0013). At most three hints per image,
   * exact first. `bit_count` needs the `bit(64)` cast on PostgreSQL 16 (D-MB2-06).
   */
  private async duplicateHints(ids: string[]): Promise<Map<string, DuplicateHint[]>> {
    const out = new Map<string, DuplicateHint[]>();
    if (ids.length === 0) return out;
    const [threshold] = (await this.db.db.execute(sql`
      SELECT coalesce((SELECT (value #>> '{}')::int FROM settings WHERE key = 'media.phash_hamming_max'), 8) AS t`)) as unknown as {
      t: number;
    }[];
    const t = Number(threshold?.t ?? 8);
    const rows = (await this.db.db.execute(sql`
      SELECT f.id AS file_id, h.other_id, h.kind, h.distance
        FROM files f
        CROSS JOIN LATERAL (
          SELECT * FROM (
            SELECT o.id AS other_id, 'exact'::text AS kind, 0 AS distance
              FROM files o
             WHERE f.sha256 IS NOT NULL AND o.sha256 = f.sha256 AND o.id <> f.id
               AND o.owner_user_id <> f.owner_user_id
               AND o.scan_status = 'clean' AND o.deleted_at IS NULL
            UNION ALL
            SELECT o.id, 'near', bit_count((o.phash # f.phash)::bit(64))::int
              FROM files o
             WHERE f.phash IS NOT NULL AND o.phash IS NOT NULL AND o.id <> f.id
               AND (f.sha256 IS NULL OR o.sha256 IS DISTINCT FROM f.sha256)
               AND o.scan_status = 'clean' AND o.deleted_at IS NULL
               AND bit_count((o.phash # f.phash)::bit(64)) <= ${t}
          ) c
          ORDER BY (c.kind = 'exact') DESC, c.distance, c.other_id
          LIMIT 3
        ) h
       WHERE f.id IN (${sql.join(
         ids.map((i) => sql`${i}::uuid`),
         sql`, `,
       )})`)) as unknown as {
      file_id: string;
      other_id: string;
      kind: 'exact' | 'near';
      distance: number;
    }[];
    for (const r of rows) {
      const list = out.get(r.file_id) ?? [];
      list.push({ file_id: r.other_id, kind: r.kind, distance: Number(r.distance) });
      out.set(r.file_id, list);
    }
    return out;
  }

  /**
   * Approve or remove a waiting image, audited with the staff reason. Only `pending` and
   * `flagged` images can be decided; anything else answers 409 INVALID_STATE.
   */
  async decide(
    staff: StaffActor,
    id: string,
    body: ModerationDecision,
    reason: string,
  ): Promise<ModerationDecisionResult> {
    const next = body.decision === 'approve' ? 'approved' : 'removed';
    return this.db.db.transaction(async (tx) => {
      // Lock order as the owner API and the worker: project rows first, then the file row.
      await this.lockProjectsOf(tx, id);
      await lockWaitingProfessional(runnerOf(tx), id);
      const [current] = await tx
        .select({
          purpose: schema.files.purpose,
          moderationStatus: schema.files.moderationStatus,
          scanStatus: schema.files.scanStatus,
        })
        .from(schema.files)
        .where(and(eq(schema.files.id, id), isNull(schema.files.deletedAt)))
        .for('update');
      if (!current || !(REVIEWED as readonly string[]).includes(current.purpose)) {
        throw new ApiError('NOT_FOUND');
      }
      if (
        current.scanStatus !== 'clean' ||
        !(WAITING as readonly string[]).includes(current.moderationStatus)
      ) {
        throw new ApiError('INVALID_STATE');
      }
      // PT-10 FR-6: a photo held by an open rights case comes back with the case, not from here.
      if (body.decision === 'approve') {
        const [held] = (await tx.execute(
          sql`SELECT ${rightsHoldStandsSql('file', sql`${id}::uuid`)} AS held`,
        )) as unknown as { held: boolean }[];
        if (held?.held) throw new ApiError('INVALID_STATE', { rights_case: true });
      }
      // Support removes held (flagged) images only (D-P14-09); approving is Ops work.
      if (
        staff.role === 'support' &&
        (body.decision !== 'remove' || current.moderationStatus !== 'flagged')
      ) {
        throw new ApiError('STAFF_ROLE_REQUIRED');
      }
      await tx.update(schema.files).set({ moderationStatus: next }).where(eq(schema.files.id, id));
      await this.audit.write(tx, {
        actor: { actorType: 'staff', actorId: staff.staffId, reason },
        action: 'file.moderation_decided',
        entityType: 'file',
        entityId: id,
        before: { moderation_status: current.moderationStatus },
        after: { moderation_status: next },
      });
      if (current.purpose === 'portfolio') {
        await this.portfolioEffects(tx, id, next, current.moderationStatus === 'flagged');
      }
      if (current.purpose === 'cover') await this.profileImageEffects(tx, id, next);
      // ARD 13 (D-ARD-20): removing the last visible image of a finished AI run gives its use back.
      if (current.purpose === 'ai_output' && next === 'removed')
        await returnAiUseWhenAllHeld(tx, id);
      return { file_id: id, moderation_status: next };
    });
  }

  private async lockProjectsOf(tx: Tx, fileId: string): Promise<void> {
    const uses = await tx
      .select({ projectId: schema.portfolioImages.projectId })
      .from(schema.portfolioImages)
      .where(eq(schema.portfolioImages.fileId, fileId));
    if (uses.length === 0) return;
    await tx
      .select({ id: schema.portfolioProjects.id })
      .from(schema.portfolioProjects)
      .where(
        inArray(
          schema.portfolioProjects.id,
          uses.map((u) => u.projectId),
        ),
      )
      .orderBy(asc(schema.portfolioProjects.id))
      .for('update');
  }

  /**
   * A profile photo or logo that waited for this decision (0202): approved, it takes its place on the
   * profile whether or not the professional still has the page open; either way they are told.
   */
  private async profileImageEffects(tx: Tx, fileId: string, next: 'approved' | 'removed') {
    const settled = await settleWaitingImage(runnerOf(tx), fileId, next === 'approved');
    if (!settled) return;
    await this.notifications.emit(tx, {
      userId: settled.ownerUserId,
      copy:
        next === 'approved'
          ? ntf69PictureApproved(settled.kind)
          : ntf69PictureRefused(settled.kind, settled.previousFileId !== null),
      entity: { type: 'professional', id: settled.professionalId },
      dedupeKey: ntf69DedupeKey(fileId),
    });
  }

  /**
   * NTF-69 once the last waiting photo of a project is decided and at least one is approved. Nothing
   * is published (D-P6-24), so a draft's notice asks for it.
   */
  private async projectPhotosDecided(tx: Tx, projectId: string, fileId: string): Promise<void> {
    const [project] = (await tx.execute(sql`
      SELECT pp.title, pp.status::text AS status, pr.user_id,
             count(*) FILTER (WHERE ${sql.raw(readyImageSql('pi', 'f'))})::int AS ready,
             count(*) FILTER (WHERE f.deleted_at IS NULL AND f.scan_status <> 'blocked'
                                AND f.moderation_status IN ('pending', 'flagged'))::int AS waiting
        FROM portfolio_projects pp
        JOIN professionals pr ON pr.id = pp.professional_id
        JOIN portfolio_images pi ON pi.project_id = pp.id
        JOIN files f ON f.id = pi.file_id
       WHERE pp.id = ${projectId} AND pp.deleted_at IS NULL
       GROUP BY pp.id, pr.id`)) as unknown as {
      title: string;
      status: string;
      user_id: string;
      ready: number;
      waiting: number;
    }[];
    if (!project || project.waiting > 0 || project.ready === 0) return;
    await this.notifications.emit(tx, {
      userId: project.user_id,
      copy: ntf69ProjectPhotosApproved(project.title, projectId, project.status === 'published'),
      entity: { type: 'portfolio_project', id: projectId },
      dedupeKey: ntf69DedupeKey(fileId),
    });
  }

  /**
   * Portfolio effects of a staff decision, in the decision's transaction (addendum B4):
   * - approve: the photo is ready; completeness is recomputed. Approving a held (flagged) photo
   *   releases its held project when nothing else holds it (P14, D-P14-48); approving a photo that
   *   was only waiting for review publishes nothing (D-P6-24, D-P6-57).
   * - remove: the shared hold rule (a published project left with no ready photo is held and
   *   audited), the stored cover moves to the next ready photo, one in-app NTF-33 row without the
   *   staff reason (D-P6-25), and completeness.
   */
  private async portfolioEffects(
    tx: Tx,
    fileId: string,
    next: 'approved' | 'removed',
    wasHeld: boolean,
  ): Promise<void> {
    const images = await tx
      .select({
        id: schema.portfolioImages.id,
        projectId: schema.portfolioImages.projectId,
        professionalId: schema.portfolioProjects.professionalId,
      })
      .from(schema.portfolioImages)
      .innerJoin(
        schema.portfolioProjects,
        eq(schema.portfolioProjects.id, schema.portfolioImages.projectId),
      )
      .where(
        and(eq(schema.portfolioImages.fileId, fileId), isNull(schema.portfolioProjects.deletedAt)),
      );
    const professionals = new Set<string>();
    for (const image of images) {
      professionals.add(image.professionalId);
      // P14 (08 §4.6.5): approving a held photo releases a project the hold put on review, when
      // nothing else holds it (`reopenPortfolioProject`, D-P14-48). A photo simply waiting for
      // review never held its project, so its approval changes nothing (D-P6-24).
      if (next === 'approved' && wasHeld) {
        await reopenPortfolioProject(runnerOf(tx), image.projectId, { force: false });
      }
      // A photo staff took away after it was approved says nothing new about the others.
      if (next === 'approved' || !wasHeld) {
        await this.projectPhotosDecided(tx, image.projectId, fileId);
      }
      if (next !== 'removed') continue;
      const result = await withholdPortfolioImage(runnerOf(tx), image.id, { moveCover: true });
      if (!result) continue;
      await this.notifications.emit(tx, {
        userId: result.ownerUserId,
        copy: ntf33PortfolioPhotoHidden(result.projectId),
        entity: { type: 'portfolio_project', id: result.projectId },
        dedupeKey: ntf33FileDedupeKey(fileId),
      });
    }
    for (const professionalId of professionals) {
      await this.professionals.refreshMissing(professionalId, tx);
    }
  }
}

/**
 * ARD 13 (D-ARD-20): the API side of the worker's `returnUseWhenAllHeld` (same rule, same 03A
 * marker): when every stored image of the finished run that made `fileId` is now flagged or
 * removed, the run's use is given back once. Active runs are left to J-30's own finish.
 */
export async function returnAiUseWhenAllHeld(tx: Tx, fileId: string): Promise<boolean> {
  const runs = (await tx.execute(sql`
    SELECT r.id, r.user_id, r.capability::text AS capability, r.status::text AS status, r.started_at,
           r.output->>'usage_returned' AS returned,
           (SELECT count(*)::int FROM ai_run_outputs o WHERE o.run_id = r.id) AS stored,
           (SELECT count(*)::int FROM ai_run_outputs o JOIN files f ON f.id = o.file_id
             WHERE o.run_id = r.id AND f.moderation_status IN ('flagged', 'removed')) AS held
      FROM ai_runs r
     WHERE r.id = (SELECT run_id FROM ai_run_outputs WHERE file_id = ${fileId} LIMIT 1)
       FOR UPDATE OF r`)) as unknown as {
    id: string;
    user_id: string;
    capability: string;
    status: string;
    started_at: Date | string | null;
    returned: string | null;
    stored: number;
    held: number;
  }[];
  const run = runs[0];
  if (!run || run.returned != null || !run.started_at) return false;
  if (['queued', 'running', 'partial'].includes(run.status)) return false;
  if (Number(run.stored) === 0 || Number(run.held) !== Number(run.stored)) return false;
  const limits = (await tx.execute(sql`
    SELECT (value->${run.capability}->>'period_days')::int AS days FROM settings WHERE key = 'ai.limits'`)) as unknown as {
    days: number | null;
  }[];
  const periodMs = (limits[0]?.days ?? 30) * 86_400_000;
  const periodStart = new Date(Math.floor(new Date(run.started_at).getTime() / periodMs) * periodMs)
    .toISOString()
    .slice(0, 10);
  await tx.execute(sql`
    UPDATE ai_usage SET count = greatest(count - 1, 0)
     WHERE user_id = ${run.user_id} AND capability = ${run.capability}::ai_capability
       AND period_start = ${periodStart}::date`);
  await tx.execute(sql`
    UPDATE ai_runs SET output = coalesce(output, '{}'::jsonb) || '{"usage_returned": true}'::jsonb,
           progress = progress || '{"use_returned": true}'::jsonb
     WHERE id = ${run.id}`);
  return true;
}
