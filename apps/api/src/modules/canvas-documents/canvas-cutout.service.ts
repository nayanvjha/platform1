import { Inject, Injectable } from '@nestjs/common';
import type {
  CanvasCutoutCheck,
  CanvasCutoutRefusal,
  CanvasCutoutStarted,
  CanvasCutoutState,
  CanvasOpResult,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { CANVAS_CUTOUT_JOB, type CanvasCutoutData } from '@tatva/storage';
import type { Queue } from 'bullmq';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { CANVAS_EXPORT_JOBS, DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { CanvasDocumentsService } from './canvas-documents.service';

/** FR-6: the largest picture that is cut out. */
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_EDGE = 4096;
const json = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));

interface Picture {
  type: string;
  file_id: string | null;
  mine: boolean | null;
  allows_change: boolean;
  from_catalogue: boolean;
  size_bytes: number | string | null;
  width: number | null;
  height: number | null;
  ready: boolean | null;
}
interface JobRow {
  id: string;
  document_id: string;
  element_id: string;
  status: CanvasCutoutState['status'];
  file_id: string | null;
  placed_element_id: string | null;
}

/**
 * MB-03 FR-6 and FR-7 (`mvx_moodboard_cutout`): cut one picture out of its background. Only an editor
 * asks, and only for a picture that is their own, or a catalogue picture whose permission allows
 * changes. The worker makes the new picture; the first read after that places it above the original as
 * one ordinary change, so it is saved, shared and undone like any other. The original never changes.
 */
@Injectable()
export class CanvasCutoutService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    @Inject(CANVAS_EXPORT_JOBS) private readonly jobs: Queue,
    private readonly docs: CanvasDocumentsService,
    private readonly features: FeatureFlagsService,
  ) {}

  private get db() {
    return this.handle.db;
  }

  private async on(): Promise<void> {
    await this.docs.assertOn();
    await this.features.assertOn('mvx_moodboard_cutout', () => new ApiError('FEATURE_OFF'));
  }

  /** The picture on this item, and why it cannot be cut out (null when it can). */
  private async look(
    me: string,
    docId: string,
    elementId: string,
  ): Promise<{ file_id: string; refusal: CanvasCutoutRefusal | null }> {
    const [p] = (await this.db.execute(sql`
      SELECT e.type, e.file_id, f.owner_user_id = ${me} AS mine, f.size_bytes, f.width, f.height,
             (f.scan_status = 'clean' AND f.exif_stripped) AS ready,
             EXISTS (SELECT 1 FROM catalogue_product_images pi WHERE pi.file_id = e.file_id) AS from_catalogue,
             EXISTS (SELECT 1 FROM catalogue_product_images pi
                       JOIN catalogue_source_permissions sp ON sp.id = pi.permission_id
                      WHERE pi.file_id = e.file_id AND sp.allow_transform AND sp.revoked_at IS NULL
                        AND (sp.expires_on IS NULL OR sp.expires_on >= current_date)) AS allows_change
        FROM canvas_elements e LEFT JOIN files f ON f.id = e.file_id AND f.deleted_at IS NULL
       WHERE e.id = ${elementId} AND e.document_id = ${docId} AND e.deleted_at IS NULL`)) as unknown as Picture[];
    if (!p) throw new ApiError('NOT_FOUND');
    if (!p.file_id || p.mine === null || (p.type !== 'image' && p.type !== 'product'))
      return { file_id: '', refusal: 'not_a_picture' };
    const refusal = ((): CanvasCutoutRefusal | null => {
      if (!p.mine && !p.allows_change) return p.from_catalogue ? 'licence' : 'not_yours';
      if (!p.ready) return 'checking';
      if (Number(p.size_bytes ?? 0) > MAX_BYTES || Math.max(p.width ?? 0, p.height ?? 0) > MAX_EDGE)
        return 'too_large';
      return null;
    })();
    return { file_id: p.file_id, refusal };
  }

  async check(actor: UserActor, docId: string, elementId: string): Promise<CanvasCutoutCheck> {
    await this.on();
    await this.docs.access(this.db, actor.userId, docId, 'edit');
    const { refusal } = await this.look(actor.userId, docId, elementId);
    const [open] = (await this.db.execute(sql`
      SELECT id FROM canvas_cutout_jobs
       WHERE element_id = ${elementId} AND document_id = ${docId} AND member_id = ${actor.userId}
         AND (status IN ('queued', 'running')
              OR (status = 'done' AND file_id IS NOT NULL AND placed_element_id IS NULL))
       ORDER BY created_at DESC LIMIT 1`)) as unknown as { id: string }[];
    return { allowed: refusal === null, reason: refusal, job_id: open?.id ?? null };
  }

  async start(actor: UserActor, docId: string, elementId: string): Promise<CanvasCutoutStarted> {
    await this.on();
    await this.docs.access(this.db, actor.userId, docId, 'edit');
    const { file_id, refusal } = await this.look(actor.userId, docId, elementId);
    if (refusal === 'too_large') throw new ApiError('FILE_TOO_LARGE', { reason: refusal });
    if (refusal === 'not_yours' || refusal === 'licence')
      throw new ApiError('FORBIDDEN', { reason: refusal });
    if (refusal === 'checking') throw new ApiError('FILE_NOT_READY', { reason: refusal });
    if (refusal) throw new ApiError('AI_INPUT_NOT_ALLOWED', { reason: refusal });
    const [made] = (await this.db.execute(sql`
      INSERT INTO canvas_cutout_jobs (document_id, element_id, member_id, source_file_id)
      VALUES (${docId}, ${elementId}, ${actor.userId}, ${file_id})
      ON CONFLICT (element_id, member_id) WHERE status IN ('queued', 'running') DO NOTHING
      RETURNING id`)) as unknown as { id: string }[];
    if (made) {
      const data: CanvasCutoutData = { cutout_id: made.id };
      await this.jobs.add(CANVAS_CUTOUT_JOB, data, { jobId: `cc-${made.id}` });
      return { job_id: made.id };
    }
    // Asked twice for the same picture: the one already under way answers both.
    const { job_id } = await this.check(actor, docId, elementId);
    if (!job_id) throw new ApiError('INVALID_STATE');
    return { job_id };
  }

  private async row(actor: UserActor, jobId: string): Promise<JobRow> {
    const [r] = (await this.db.execute(sql`
      SELECT id, document_id, element_id, status, file_id, placed_element_id
        FROM canvas_cutout_jobs WHERE id = ${jobId} AND member_id = ${actor.userId}`)) as unknown as JobRow[];
    if (!r) throw new ApiError('NOT_FOUND');
    // Someone taken off the moodboard since cannot place anything on it.
    await this.docs.access(this.db, actor.userId, r.document_id, 'edit');
    return r;
  }

  async read(actor: UserActor, jobId: string): Promise<CanvasCutoutState> {
    await this.on();
    const r = await this.row(actor, jobId);
    if (r.status !== 'done') return { status: r.status, element_id: null, placed: null };
    if (r.placed_element_id)
      return { status: 'done', element_id: r.placed_element_id, placed: null };
    const placed = r.file_id ? await this.place(actor, r, r.file_id) : null;
    if (!placed) return { status: 'failed', element_id: null, placed: null };
    return { status: 'done', element_id: r.id, placed };
  }

  /**
   * Puts the finished picture above the original. The new item carries the job's own id, so two reads
   * at once, or one that stopped half way, can never place it twice.
   */
  private async place(actor: UserActor, r: JobRow, fileId: string): Promise<CanvasOpResult | null> {
    const [was] = (await this.db.execute(sql`
      SELECT parent_id, x, y, w, h, rotation, props,
             (SELECT coalesce(max(z), 0)::float FROM canvas_elements t
               WHERE t.document_id = e.document_id AND t.deleted_at IS NULL
                 AND t.parent_id IS NOT DISTINCT FROM e.parent_id) AS top
        FROM canvas_elements e WHERE e.id = ${r.element_id} AND e.document_id = ${r.document_id}`)) as unknown as {
      parent_id: string | null;
      x: number;
      y: number;
      w: number;
      h: number;
      rotation: number;
      props: unknown;
      top: number;
    }[];
    const [f] = (await this.db.execute(
      sql`SELECT 1 FROM files WHERE id = ${fileId} AND deleted_at IS NULL`,
    )) as unknown as unknown[];
    if (!was || !f) return null;
    const [parent] = was.parent_id
      ? ((await this.db.execute(sql`
          SELECT 1 FROM canvas_elements WHERE id = ${was.parent_id} AND deleted_at IS NULL`)) as unknown as unknown[])
      : [true];
    const from = json<Record<string, unknown>>(was.props);
    const kept = Object.fromEntries(
      ['credit', 'credit_locked', 'made_with_ai', 'source', 'alt', 'crop', 'flip_x', 'flip_y']
        .filter((k) => from[k] !== undefined)
        .map((k) => [k, from[k]]),
    );
    const { document } = await this.docs.get(actor, r.document_id);
    const [there] = (await this.db.execute(
      sql`SELECT 1 FROM canvas_elements WHERE id = ${r.id}`,
    )) as unknown as unknown[];
    const result = there
      ? null
      : await this.docs.applyBatch(
          actor,
          r.document_id,
          {
            base_version: document.version,
            ops: [
              {
                op: 'create',
                element: {
                  id: r.id,
                  type: 'image',
                  parent_id: parent ? was.parent_id : null,
                  z: Number(was.top) + 1,
                  x: Number(was.x),
                  y: Number(was.y),
                  w: Number(was.w),
                  h: Number(was.h),
                  rotation: Number(was.rotation),
                  locked: false,
                  props: { file_id: fileId, status: 'ready', ...kept },
                },
              },
            ],
          },
          new Set([fileId]),
        );
    await this.db.execute(
      sql`UPDATE canvas_cutout_jobs SET placed_element_id = ${r.id} WHERE id = ${r.id}`,
    );
    return result ?? { version: document.version, merged: false, elements: [] };
  }

  /** Stops it: a picture that is finished after this is thrown away by the worker. */
  async cancel(actor: UserActor, jobId: string): Promise<CanvasCutoutState> {
    await this.on();
    await this.row(actor, jobId);
    await this.db.execute(sql`
      UPDATE canvas_cutout_jobs SET status = 'cancelled', finished_at = now()
       WHERE id = ${jobId} AND status IN ('queued', 'running')`);
    const r = await this.row(actor, jobId);
    return { status: r.status, element_id: r.placed_element_id, placed: null };
  }
}
