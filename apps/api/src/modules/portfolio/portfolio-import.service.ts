import { createHash, randomUUID } from 'node:crypto';
import { runnerOf } from '../../common/database/transaction';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  ImportableJob,
  ImportableJobList,
  ImportableJobPhoto,
  ImportableJobPhotoList,
  PortfolioImportInput,
  PortfolioImportResult,
  PortfolioJobFacts,
  PortfolioJobFactsPatch,
  PortfolioProof,
  PortfolioScope,
  ProBudgetBand,
  RoomType,
} from '@tatva/contracts';
import { IMPORTABLE_PHOTOS_MAX } from '@tatva/contracts';
import {
  type DbHandle,
  professionalCompleteSql,
  professionalPublicSql,
  projectPublicSql,
  schema,
  consentAllowsPublic,
} from '@tatva/db';
import { keys, PROCESS_FILE_JOB, type Storage } from '@tatva/storage';
import type { Queue } from 'bullmq';
import { eq, sql } from 'drizzle-orm';
import type { Actor } from '../../common/access/access.guard';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { ApiError } from '../../common/errors/api-error';
import { notBlockedSql } from '../discovery/blocked-sql';
import { DB, MEDIA_JOBS, STORAGE } from '../../infra/infra.module';
import { ProfessionalsService } from '../professionals/professionals.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import {
  consentContentSha256,
  contentFactsOf,
  latestConsent,
  refuseDriftFromAgreement,
} from './consent-rules';
import { consentStage } from './import-rules';
import { PortfolioViews, type Runner } from './portfolio-views';
import { refreshSearchText } from './search-text';

/** The largest original copied on import (the J-12 original is a re-encoded JPEG, far smaller). */
const COPY_MAX_BYTES = 25 * 1024 * 1024;
/** Photos copied at the same moment. Each is held in memory while it moves, so not all at once. */
const COPY_AT_ONCE = 8;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The photos of a job that may be offered for import, as SQL over `project_evidence pe` and
 * `files f` (the allowlist of `photoOffered` in import-rules.ts, which tests the same rule): a camera
 * upload to the job, ready, not removed, with an original, and with no sign of AI in its own file.
 */
const OFFERED_SQL = `f.purpose = 'project_evidence' AND f.scan_status = 'clean'
  AND f.moderation_status NOT IN ('removed', 'flagged') AND f.deleted_at IS NULL
  AND (f.variants ->> 'original') IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM file_provenance fp WHERE fp.file_id = f.id
                   AND (fp.digital_source_type IS NOT NULL OR fp.tatva_run_matched))`;

interface JobRow {
  id: string;
  title: string;
  status: 'handover' | 'closed';
  closed_at: string | null;
  city: string | null;
  locality_id: string | null;
  /** Read for one job at import (`ownJob`), not in the list of jobs. */
  room_type?: RoomType | null;
}

/**
 * HZ-04: portfolio job facts and import from a Tatva job. Every route answers 404 while
 * `features.mvx_portfolio_import` is off. The import never copies the job record (P1): it reads it,
 * and copies only the photos the professional chose into their own portfolio files, which go through
 * the usual checks (J-12) before anything can be shown.
 */
@Injectable()
export class PortfolioImportService {
  private readonly logger = new Logger(PortfolioImportService.name);

  constructor(
    @Inject(DB) private readonly db: DbHandle,
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(MEDIA_JOBS) private readonly media: Queue,
    private readonly views: PortfolioViews,
    private readonly settings: SettingsService,
    private readonly professionals: ProfessionalsService,
    private readonly audit: AuditService,
  ) {}

  private async assertOn(): Promise<void> {
    const s = SETTING.mvxPortfolioImportFeatures;
    if (!(await this.settings.get(s.key, s.schema)).enabled) throw new ApiError('NOT_FOUND');
  }

  // ------------------------------------------------------------------------------------------
  // Jobs and their photos

  async importableJobs(actor: UserActor): Promise<ImportableJobList> {
    await this.assertOn();
    const pro = await this.views.professional(actor.userId);
    const rows = (await this.db.db.execute(sql`
      SELECT p.id, p.title, p.status::text AS status,
             to_char(p.closed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS closed_at,
             l.name AS city,
             (SELECT count(*)::int FROM project_evidence pe JOIN files f ON f.id = pe.file_id
               WHERE pe.project_id = p.id AND pe.uploaded_by_user_id = ${pro.userId}
                 AND ${sql.raw(OFFERED_SQL)}) AS photo_count
        FROM projects p
        JOIN conversations c ON c.id = p.conversation_id
        LEFT JOIN localities l ON l.id = c.locality_id
       WHERE p.professional_id = ${pro.id} AND p.status IN ('handover', 'closed')
         AND NOT EXISTS (SELECT 1 FROM portfolio_projects pp
                          WHERE pp.source_job_id = p.id AND pp.deleted_at IS NULL)
       ORDER BY coalesce(p.closed_at, p.updated_at) DESC, p.id
       LIMIT 100`)) as unknown as (JobRow & { photo_count: number })[];
    return {
      data: rows.map((r): ImportableJob => ({
        id: r.id,
        title: r.title,
        status: r.status,
        city: r.city,
        closed_at: r.closed_at,
        photo_count: r.photo_count,
      })),
    };
  }

  async jobPhotos(actor: UserActor, jobId: string): Promise<ImportableJobPhotoList> {
    await this.assertOn();
    const pro = await this.views.professional(actor.userId);
    await this.ownJob(pro.id, jobId, this.db.db);
    const rows = await this.offered(jobId, pro.userId, this.db.db);
    const data: ImportableJobPhoto[] = [];
    for (const r of rows) {
      const key = r.variants.thumb ?? r.variants.display;
      const thumb = key ? (await this.storage.signedRead(key, 'image/jpeg')).url : null;
      data.push({ file_id: r.file_id, caption: r.caption, thumb_url: thumb, added_at: r.added_at });
    }
    return { data };
  }

  // ------------------------------------------------------------------------------------------
  // Import

  async import(actor: UserActor, body: PortfolioImportInput): Promise<PortfolioImportResult> {
    await this.assertOn();
    const pro = await this.views.professional(actor.userId);
    if (pro.publishingSuspendedAt) throw new ApiError('PUBLISHING_SUSPENDED');
    const job = await this.ownJob(pro.id, body.job_id, this.db.db);
    // Only photos offered for this job, never a raw id from elsewhere (FR-8 and 11).
    const offered = new Map(
      (await this.offered(job.id, pro.userId, this.db.db)).map((r) => [r.file_id, r] as const),
    );
    const chosen = body.image_file_ids.map((fid) => offered.get(fid));
    if (chosen.some((c) => !c)) {
      throw new ApiError('VALIDATION_FAILED', {
        fields: [{ path: 'image_file_ids', rule: 'not_offered' }],
      });
    }
    const limits = await this.settings.get(
      SETTING.portfolioLimits.key,
      SETTING.portfolioLimits.schema,
    );
    if (chosen.length > limits.max_images_per_project) {
      throw new ApiError('LIMIT_REACHED', { limit: limits.max_images_per_project });
    }

    // Copy each chosen photo into a new portfolio file of the professional before the transaction,
    // so no storage call holds row locks. An object left by a failed transaction is never served.
    // COPY_AT_ONCE at a time, each starting as another ends; the chosen order is kept (AC-5).
    const copies = new Array<{
      fileId: string;
      bytes: number;
      sha256: string;
      caption: string | null;
    }>(chosen.length);
    let next = 0;
    const copier = async () => {
      while (next < chosen.length) {
        const at = next++;
        const c = chosen[at]!;
        const from = c.variants.original!;
        const fileId = randomUUID();
        // The store copies the photo itself, so nothing is sent back; the read is for its checksum.
        // Stored originals are never rewritten, so both see the same bytes.
        const [bytes] = await Promise.all([
          this.storage.read(from, COPY_MAX_BYTES),
          this.storage.copyPrivate(from, keys.incoming(fileId)),
        ]);
        copies[at] = {
          fileId,
          bytes: bytes.length,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          caption: c.caption,
        };
      }
    };
    await Promise.all(Array.from({ length: COPY_AT_ONCE }, copier));

    const projectId = await this.db.db.transaction(async (tx) => {
      // The job row is locked so two imports of the same job cannot both pass.
      await tx.execute(sql`SELECT 1 FROM projects WHERE id = ${job.id} FOR UPDATE`);
      const [already] = (await tx.execute(sql`
        SELECT 1 AS x FROM portfolio_projects
         WHERE source_job_id = ${job.id} AND deleted_at IS NULL LIMIT 1`)) as unknown as unknown[];
      if (already) throw new ApiError('INVALID_STATE', { rule: 'job_already_imported' });
      const [last] = await tx
        .select({ n: sql<number>`coalesce(max(${schema.portfolioProjects.sortOrder}), 0) + 1` })
        .from(schema.portfolioProjects)
        .where(eq(schema.portfolioProjects.professionalId, pro.id));
      const title = body.title ?? (job.title.length >= 3 ? job.title : 'Project done on Tatva');
      const year = job.closed_at ? new Date(job.closed_at).getUTCFullYear() : null;
      const [row] = await tx
        .insert(schema.portfolioProjects)
        .values({
          professionalId: pro.id,
          title,
          categoryId: pro.primaryCategoryId,
          localityId: job.locality_id,
          roomType: job.room_type ?? null,
          year,
          status: 'draft',
          sourceJobId: job.id,
          sortOrder: Number(last?.n ?? 1),
        })
        .returning();
      await tx.insert(schema.files).values(
        copies.map((c) => ({
          id: c.fileId,
          ownerUserId: actor.userId,
          purpose: 'portfolio' as const,
          storageKey: keys.incoming(c.fileId),
          mime: 'image/jpeg',
          sizeBytes: c.bytes,
          sha256: c.sha256,
          moderationStatus: 'pending' as const,
          uploadCompletedAt: new Date(),
        })),
      );
      const images = await tx
        .insert(schema.portfolioImages)
        .values(
          copies.map((c, at) => ({
            projectId: row!.id,
            fileId: c.fileId,
            caption: c.caption ? c.caption.slice(0, 300) : null,
            sortOrder: at + 1,
          })),
        )
        .returning();
      const first = images.find((img) => img.sortOrder === 1)?.id ?? null;
      await tx
        .update(schema.portfolioProjects)
        .set({ coverImageId: first })
        .where(eq(schema.portfolioProjects.id, row!.id));
      await refreshSearchText(tx, row!.id);
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: 'portfolio.project_import',
        entityType: 'portfolio_project',
        entityId: row!.id,
        after: { source_job_id: job.id, image_count: copies.length },
      });
      await this.professionals.refreshMissing(pro.id, tx);
      return row!.id;
    });

    // After commit: the usual checks (scan, strip, derivatives, moderation). A lost enqueue heals
    // when the file is next touched; it is logged, never turned into an error.
    await Promise.all(
      copies.map((c) =>
        this.media
          .add(PROCESS_FILE_JOB, { fileId: c.fileId }, { jobId: `j12-${c.fileId}` })
          .catch((err: unknown) =>
            this.logger.warn({ fileId: c.fileId, error: (err as Error).name }, 'J-12 not enqueued'),
          ),
      ),
    );
    return { portfolio_project_id: projectId, image_count: copies.length };
  }

  // ------------------------------------------------------------------------------------------
  // Job facts (any project of the caller)

  async facts(actor: UserActor, portfolioProjectId: string): Promise<PortfolioJobFacts> {
    await this.assertOn();
    const pro = await this.views.professional(actor.userId);
    return this.factsOf(pro, portfolioProjectId, this.db.db);
  }

  async patchFacts(
    actor: UserActor,
    portfolioProjectId: string,
    body: PortfolioJobFactsPatch,
  ): Promise<PortfolioJobFacts> {
    await this.assertOn();
    return this.db.db.transaction(async (tx) => {
      const pro = await this.views.professional(actor.userId, tx);
      const lp = await this.views.load(pro, portfolioProjectId, tx, 'update');
      const set: Partial<typeof schema.portfolioProjects.$inferInsert> = {};
      if (body.area_sqft !== undefined) set.areaSqft = body.area_sqft;
      if (body.budget_band !== undefined) set.jobBudgetBand = body.budget_band;
      if (body.scope !== undefined) set.scope = body.scope;
      await tx
        .update(schema.portfolioProjects)
        .set(set)
        .where(eq(schema.portfolioProjects.id, lp.project.id));
      await refreshSearchText(tx, lp.project.id);
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: 'portfolio.project_update',
        entityType: 'portfolio_project',
        entityId: lp.project.id,
        after: { fields: Object.keys(body).sort() },
      });
      // Area, budget band and scope are part of what the client agreed to: a published project
      // moves to draft and asks again before they change.
      await refuseDriftFromAgreement(tx, await this.views.load(pro, lp.project.id, tx));
      return this.factsOf(pro, lp.project.id, tx);
    });
  }

  private async factsOf(
    pro: Awaited<ReturnType<PortfolioViews['professional']>>,
    portfolioProjectId: string,
    runner: Runner,
  ): Promise<PortfolioJobFacts> {
    const lp = await this.views.load(pro, portfolioProjectId, runner);
    const p = lp.project;
    let sourceJob: PortfolioJobFacts['source_job'] = null;
    if (p.sourceJobId) {
      const [j] = (await runner.execute(sql`
        SELECT id, title, status::text AS status FROM projects
         WHERE id = ${p.sourceJobId} AND professional_id = ${pro.id}`)) as unknown as {
        id: string;
        title: string;
        status: string;
      }[];
      sourceJob = j ?? null;
    }
    const latest = await latestConsent(runner, p.id);
    return {
      area_sqft: p.areaSqft,
      budget_band: p.jobBudgetBand as ProBudgetBand | null,
      scope: p.scope as PortfolioScope[],
      source_job: sourceJob,
      consent_stage: consentStage(p.sourceJobId, latest, consentContentSha256(contentFactsOf(lp))),
      done_on_tatva: sourceJob !== null,
    };
  }

  // ------------------------------------------------------------------------------------------
  // Public proof

  /** "Done on Tatva" for a public project; the same 404 as the project itself otherwise. */
  async proof(portfolioProjectId: string, viewer?: Actor): Promise<PortfolioProof> {
    await this.assertOn();
    if (!UUID.test(portfolioProjectId)) throw new ApiError('NOT_FOUND');
    const s = this.db.sql;
    const gate = SETTING.mvxProGateFeatures;
    const complete = (await this.settings.get(gate.key, gate.schema)).enabled
      ? professionalCompleteSql('pr')
      : 'true';
    const [p] = await s<
      {
        year: number | null;
        area_sqft: number | null;
        job_budget_band: string | null;
        scope: string[];
        done: boolean;
        imported: boolean;
      }[]
    >`
      SELECT pp.year, pp.area_sqft, pp.job_budget_band, pp.scope,
             pp.source_job_id IS NOT NULL AS imported,
             (pp.source_job_id IS NOT NULL
              AND EXISTS (SELECT 1 FROM projects j WHERE j.id = pp.source_job_id
                           AND j.professional_id = pp.professional_id
                           AND j.status IN ('handover', 'closed'))) AS done
        FROM portfolio_projects pp
        JOIN professionals pr ON pr.id = pp.professional_id
        JOIN users u ON u.id = pr.user_id
       WHERE pp.id = ${portfolioProjectId}
         AND ${s.unsafe(projectPublicSql('pp', 'pr', 'u'))}
         AND ${s.unsafe(professionalPublicSql('pr', 'u'))}
         AND ${s.unsafe(complete)} AND ${notBlockedSql(s, viewer, 'pr.user_id')}`;
    if (!p) throw new ApiError('NOT_FOUND');
    // An imported project's job facts are the client's too: none until they agreed to them.
    const agreed =
      !p.imported ||
      (await this.db.db.transaction((tx) => consentAllowsPublic(runnerOf(tx), portfolioProjectId)));
    return {
      done_on_tatva: p.done,
      year: p.year,
      area_sqft: agreed ? p.area_sqft : null,
      budget_band: agreed ? (p.job_budget_band as ProBudgetBand | null) : null,
      scope: agreed ? (p.scope as PortfolioScope[]) : [],
    };
  }

  // ------------------------------------------------------------------------------------------

  /** One of the caller's handed-over or closed jobs; any other job is the same 404. */
  private async ownJob(proId: string, jobId: string, runner: Runner): Promise<JobRow> {
    if (!UUID.test(jobId)) throw new ApiError('NOT_FOUND');
    const [job] = (await runner.execute(sql`
      SELECT p.id, p.title, p.status::text AS status,
             to_char(p.closed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS closed_at,
             l.name AS city, l.id AS locality_id,
             -- A job records no room. The homeowner's own request in this conversation may: used
             -- only when every request there names the same room, else the professional chooses.
             (SELECT CASE WHEN count(DISTINCT q.room_type) = 1 THEN min(q.room_type) END
                FROM consultation_requests q
               WHERE q.conversation_id = p.conversation_id AND q.status <> 'declined') AS room_type
        FROM projects p
        JOIN conversations c ON c.id = p.conversation_id
        LEFT JOIN localities l ON l.id = c.locality_id AND l.active
       WHERE p.id = ${jobId} AND p.professional_id = ${proId}`)) as unknown as JobRow[];
    if (!job) throw new ApiError('NOT_FOUND');
    if (job.status !== 'handover' && job.status !== 'closed') {
      throw new ApiError('INVALID_STATE', { rule: 'job_not_finished' });
    }
    return job;
  }

  /**
   * Only photos the professional took and added to the job: a copy of a homeowner's own photo would
   * outlive her erasure before any consent exists (whether to offer hers is a founder decision).
   */
  private async offered(jobId: string, proUserId: string, runner: Runner) {
    return (await runner.execute(sql`
      SELECT f.id AS file_id, pe.caption, f.variants,
             to_char(pe.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS added_at
        FROM project_evidence pe JOIN files f ON f.id = pe.file_id
       WHERE pe.project_id = ${jobId} AND pe.uploaded_by_user_id = ${proUserId}
         AND ${sql.raw(OFFERED_SQL)}
       ORDER BY pe.created_at, pe.id
       LIMIT ${IMPORTABLE_PHOTOS_MAX}`)) as unknown as {
      file_id: string;
      caption: string | null;
      variants: { original?: string; display?: string; thumb?: string };
      added_at: string;
    }[];
  }
}
