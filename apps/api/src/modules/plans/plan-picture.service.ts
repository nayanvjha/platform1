import { Inject, Injectable } from '@nestjs/common';
import {
  PLAN_PICTURE_KIND,
  PLAN_PICTURE_PROMPT_VERSION,
  PLAN_PICTURE_SIZE,
  UUID_PATTERN,
  type PlanPictureRequest,
  type PlanPictureResult,
  type PlanPictureSource,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import {
  cameraHash,
  PictureLineCache,
  pictureLevel,
  pictureInstruction,
  pictureLineReference,
  pictureSpecHashes,
} from '@tatva/design';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { AiGatewayService } from '../ai/gateway.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { planAccess, roleCan } from './plan-access';
import { readStoredPlan } from './plan-store';
import { PlansService } from './plans.service';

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
}
