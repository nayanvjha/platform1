import { Inject, Injectable } from '@nestjs/common';
import {
  PLAN_PICTURE_KIND,
  PLAN_PICTURE_LABEL,
  PLAN_PICTURE_PROMPT_VERSION,
  PLAN_PICTURE_SIZE,
  UUID_PATTERN,
  PlanCamera,
  PlanPictureChecks,
  PlanPictureSource,
  type PlanPictureItem,
  type PlanPictureList,
  type PlanPictureRequest,
  type PlanPictureResult,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import {
  cameraHash,
  PictureLineCache,
  pictureLevel,
  pictureInstruction,
  pictureLineReference,
  pictureNow,
  pictureSpecHashes,
  pictureStaleness,
  type PictureNow,
} from '@tatva/design';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { AiGatewayService } from '../ai/gateway.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { planAccess, roleCan } from './plan-access';
import { readStoredPlan } from './plan-store';
import { PlansService } from './plans.service';

interface PictureRow {
  id: string;
  status: PlanPictureItem['status'];
  created_at: Date | string;
  camera: unknown;
  source: unknown;
  file_id: string | null;
  checks: unknown;
}

/** Pictures listed per read (newest first). */
export const PLAN_PICTURE_LIST_MAX = 50;

interface RenderRow {
  id: string;
  sha256: string | null;
  width: number | null;
  height: number | null;
  purpose: string;
  visibility: string;
  scan_status: string;
  uploaded_at: Date | string | null;
  version_at: Date | string;
}

/**
 * AHS-P07.1: "Picture from this view". A person who may edit a plan asks Tatva AI for a visual idea
 * made from a view of the plan's current saved version. The server checks the version and the
 * render, works out every source hash itself (never from the request), keeps the line drawing of
 * the same camera as the drift reference (AHS-P07.3), and queues one `plan_render` run through the
 * gateway (consent, the capability switch, limits, the envelope, dedupe) and J-30. The instruction is
 * the fixed words of the pinned `picture.p2` prompt row followed by the room description AHS-P07.2's
 * compiler writes from the plan (`pictureInstruction`); nothing the person typed enters it. Behind
 * `plan_picture_from_view` (404 while off).
 *
 * "Approved version" is the plan's current saved version (decision 2 of the P07.1 report): the
 * picture is an idea, never a professional approval, so execution approval is not required.
 */
@Injectable()
export class PlanPictureService {
  /** Same plan version and camera reuse the line drawing (a stored version never changes). */
  private readonly lines = new PictureLineCache();

  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly plans: PlansService,
    private readonly flags: FeatureFlagsService,
    private readonly gateway: AiGatewayService,
  ) {}

  async create(
    actor: UserActor,
    planId: string,
    body: PlanPictureRequest,
    key: string | undefined,
  ): Promise<PlanPictureResult> {
    await this.plans.assertOn();
    await this.flags.assertOn('plan_picture_from_view', () => new ApiError('NOT_FOUND'));
    if (!key || !UUID_PATTERN.test(key.trim())) throw new ApiError('IDEMPOTENCY_KEY_REQUIRED');
    const { plan, role } = await planAccess(this.handle.db, actor.userId, planId, 'read');
    if (!roleCan(role, 'write')) throw new ApiError('FORBIDDEN');
    if (plan.current_version !== body.version)
      throw new ApiError('INVALID_STATE', {
        reason: 'not_current_version',
        current_version: plan.current_version,
      });

    const [file] = await this.handle.sql<RenderRow[]>`
      SELECT f.id, f.sha256, f.width, f.height, f.purpose::text AS purpose,
             f.visibility::text AS visibility, f.scan_status::text AS scan_status,
             f.upload_completed_at AS uploaded_at, v.created_at AS version_at
        FROM files f
        JOIN home_plan_versions v ON v.plan_id = ${planId} AND v.version = ${body.version}
       WHERE f.id = ${body.render_file_id} AND f.owner_user_id = ${actor.userId}
         AND f.deleted_at IS NULL`;
    if (!file || file.purpose !== 'ai_input' || file.visibility !== 'private')
      throw new ApiError('NOT_FOUND');
    if (file.scan_status !== 'clean' || !file.sha256 || !file.uploaded_at)
      throw new ApiError('INVALID_STATE', { reason: 'render_not_ready' });
    if (new Date(file.uploaded_at).getTime() < new Date(file.version_at).getTime())
      throw new ApiError('INVALID_STATE', { reason: 'render_older_than_version' });
    if (file.width !== PLAN_PICTURE_SIZE.width_px || file.height !== PLAN_PICTURE_SIZE.height_px)
      throw new ApiError('VALIDATION_FAILED', {
        field: 'render_file_id',
        reason: 'size',
        expected: PLAN_PICTURE_SIZE,
      });

    const scene = readStoredPlan(planId, plan.scene);
    const camera = body.camera;
    const frame = { ...PLAN_PICTURE_SIZE, fov_deg: body.fov_deg };
    const camHash = await cameraHash(camera);
    const [specHashes, lineRef, words] = await Promise.all([
      pictureSpecHashes(scene, pictureLevel(scene, camera)),
      this.lines.get(PictureLineCache.key(planId, body.version, camHash, frame), () =>
        pictureLineReference(scene, camera, frame),
      ),
      // AHS-P07.2: the room description compiled by code from the same stored version and camera.
      this.plans
        .finishList()
        .then((finishes) => pictureInstruction(scene, camera, { frame, finishes })),
    ]);
    const source: PlanPictureSource = {
      plan_id: planId,
      plan_version: body.version,
      spec_hashes: specHashes,
      camera_hash: camHash,
      render_sha256: file.sha256,
      line_ref_sha256: lineRef.sha256,
      width_px: frame.width_px,
      height_px: frame.height_px,
      fov_deg: frame.fov_deg,
    };
    const run = await this.gateway.createRun(actor, {
      capability: 'plan_render',
      inputFileIds: [file.id],
      promptVersion: PLAN_PICTURE_PROMPT_VERSION,
      params: {
        kind: PLAN_PICTURE_KIND,
        plan_id: planId,
        concepts: 1,
        aspect: '3:2',
        camera,
        source,
        // AHS-P07.2: the compiler version, its words (no digit, no member text) and the fact ids
        // each phrase traces to. The worker sends the pinned row's fixed words, then these words.
        prompt_compiler_version: words.compiler_version,
        picture_prompt: words.text,
        prompt_trimmed: words.trimmed,
        facts: words.facts.map((f) => f.id),
      },
      nonce: key.trim(),
      projectId: plan.project_id ?? undefined,
    });
    const [row] = await this.handle.sql<{ status: PlanPictureResult['status'] }[]>`
      SELECT status::text AS status FROM ai_runs WHERE id = ${run.runId}`;
    return { run_id: run.runId, status: row?.status ?? 'queued', replayed: run.replayed };
  }

  /**
   * AHS-P07.3: the caller's own pictures of this plan, newest first, each with its drift verdict
   * (`checks.drift`, written by the worker) and its staleness, computed now from the stored
   * `checks.source` and the plan's current version (`pictureStaleness`; nothing is stored or
   * changed). Read access to the plan; only the caller's own runs (a picture is a private file).
   * 404 while `plan_picture_from_view` is off.
   */
  async list(actor: UserActor, planId: string): Promise<PlanPictureList> {
    await this.plans.assertOn();
    await this.flags.assertOn('plan_picture_from_view', () => new ApiError('NOT_FOUND'));
    const { plan } = await planAccess(this.handle.db, actor.userId, planId, 'read');
    const rows = await this.handle.sql<PictureRow[]>`
      SELECT r.id, r.status::text AS status, r.created_at, r.params->'camera' AS camera,
             r.params->'source' AS source, o.file_id, o.checks
        FROM ai_runs r
        LEFT JOIN ai_run_outputs o ON o.run_id = r.id AND o.variant_index = 0
       WHERE r.user_id = ${actor.userId} AND r.capability = 'plan_render'
         AND r.params->>'kind' = ${PLAN_PICTURE_KIND} AND r.params->>'plan_id' = ${planId}
         AND r.deleted_at IS NULL
       ORDER BY r.created_at DESC, r.id
       LIMIT ${PLAN_PICTURE_LIST_MAX}`;
    const scene = rows.length ? readStoredPlan(planId, plan.scene) : null;
    // One set of current hashes per camera and frame (pictures of one view share it).
    const nows = new Map<string, Promise<PictureNow>>();
    const items: PlanPictureItem[] = [];
    for (const r of rows) {
      const json = (v: unknown): unknown => (typeof v === 'string' ? JSON.parse(v) : v);
      const parsed = PlanPictureChecks.safeParse(json(r.checks));
      const checks = parsed.success ? parsed.data : null;
      // The run's own source (the output's `checks.source` is a copy of it).
      const srcParsed = PlanPictureSource.safeParse(json(r.source));
      const src = srcParsed.success ? srcParsed.data : (checks?.source ?? null);
      const cam = PlanCamera.safeParse(json(r.camera));
      const camera = cam.success ? cam.data : null;
      let staleness: PlanPictureItem['staleness'] = 'current';
      if (src && scene) {
        const frame = { width_px: src.width_px, height_px: src.height_px, fov_deg: src.fov_deg };
        const camHash = camera ? await cameraHash(camera) : 'none';
        const k = PictureLineCache.key(planId, plan.current_version, camHash, frame);
        let now = nows.get(k);
        if (!now) {
          now = pictureNow(scene, plan.current_version, camera, frame, (c) =>
            this.lines.get(k, () => pictureLineReference(scene, c, frame)),
          );
          nows.set(k, now);
        }
        staleness = pictureStaleness(src, await now);
      }
      const d = checks?.drift;
      items.push({
        run_id: r.id,
        status: r.status,
        created_at: new Date(r.created_at).toISOString(),
        file_id: r.file_id,
        plan_version: src?.plan_version ?? plan.current_version,
        camera,
        label: PLAN_PICTURE_LABEL,
        render_delivered: checks?.render_delivered ?? null,
        drift: d
          ? {
              verdict: d.verdict,
              gap: d.gap,
              method: d.method,
              threshold_version: d.threshold_version,
            }
          : null,
        staleness,
      });
    }
    return { current_version: plan.current_version, items };
  }
}
