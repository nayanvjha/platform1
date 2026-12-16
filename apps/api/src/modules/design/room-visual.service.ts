import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { INJECTION_RE, stripPii, type AiRegistry } from '@tatva/ai';
import {
  DesignSceneAny,
  ROOM_CHANGE_JSON_SCHEMA,
  ROOM_CHANGE_PROMPT_VERSION,
  ROOM_VISUAL_ENGINE,
  ROOM_VISUAL_KIND,
  ROOM_VISUAL_LABEL,
  ROOM_VISUAL_PROMPT_VERSION,
  ROOM_VISUAL_STAGES,
  RoomCameraView,
  RoomChangeAnswer,
  RoomDirection,
  RoomVisualOutputChecks,
  RoomVisualSource,
  type DesignSceneV2,
  type RoomChangeRequest,
  type RoomChangeResult,
  type RoomVisualItem,
  type RoomVisualList,
  type RoomVisualRequest,
  type RoomVisualResult,
} from '@tatva/contracts';
import { canonicalJson } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import {
  applyChange,
  DEMO_LIBRARY,
  freeCameraProblem,
  roomCameras,
  roomModel,
  upgradeScene,
  validateScene,
  viewsOf,
  visualFacts,
} from '@tatva/design';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { CapabilityOutputInvalid, CapabilityRun, estimateCall } from '../ai/call-capability';
import { AiGatewayService } from '../ai/gateway.service';
import { AI_REGISTRY } from '../ai/intake';
import { LiveRulesService } from '../rulebook/live-rules.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { DesignService } from './design.service';

const LIST_MAX = 40;
const CHANGE_TIMEOUT_MS = 30_000;
/** The most text one Tatva AI call takes (contracts `StructuredRequest`). */
const USER_TEXT_MAX = 8000;

interface ProjectRow {
  id: string;
  current_version: number;
  scene: unknown;
}
interface RunRow {
  id: string;
  status: RoomVisualItem['status'];
  error_code: RoomVisualItem['error_code'];
  stage: string | null;
  created_at: Date | string;
  source: unknown;
  direction: unknown;
  output_id: string | null;
  file_id: string | null;
  reference_file_id: string | null;
  checks: unknown;
  kept: boolean | null;
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const json = (v: unknown): unknown => (typeof v === 'string' ? JSON.parse(v) : v);

/** The room itself: what a layout may not change. Finishes, pieces and the ceiling are not in it. */
const shellOf = (scene: DesignSceneV2): string => {
  const { floor_material_id: _f, wall_material_id: _w, ...room } = scene.room;
  return canonicalJson(room);
};
/** The room as drawn: ids and labels included, so the picture's words match it. */
const sceneHash = (scene: DesignSceneV2): string =>
  sha256(canonicalJson({ room: scene.room, ceiling: scene.ceiling, objects: scene.objects }));

/**
 * Room to real: the owner asks for a Tatva AI visual idea of a saved room (or of a layout card of
 * it), reads the ones made so far, and changes the room in words. This service freezes the stored
 * room into the run, so the picture can always be compared with what it was made from; the worker
 * does the drawing, the choices, the picture and the checks (`room-visual.ts`). Nothing here trusts
 * a size, a hash or a named view from the request. Behind `room_visualise` (404 while off).
 */
@Injectable()
export class RoomVisualService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    @Inject(AI_REGISTRY) private readonly registry: AiRegistry,
    private readonly settings: SettingsService,
    private readonly gateway: AiGatewayService,
    private readonly flags: FeatureFlagsService,
    private readonly design: DesignService,
    private readonly live: LiveRulesService,
  ) {}

  private assertOn(): Promise<void> {
    return this.flags.assertOn('room_visualise', () => new ApiError('NOT_FOUND'));
  }

  private async project(me: string, id: string): Promise<ProjectRow> {
    const [row] = await this.handle.sql<ProjectRow[]>`
      SELECT p.id, p.current_version, v.scene
        FROM design_projects p
        LEFT JOIN design_versions v ON v.project_id = p.id AND v.version = p.current_version
       WHERE p.id = ${id} AND p.owner_user_id = ${me} AND p.deleted_at IS NULL`;
    if (!row) throw new ApiError('DESIGN_PROJECT_NOT_FOUND');
    return row;
  }

  private sceneOf(row: ProjectRow): DesignSceneV2 {
    if (row.current_version < 1 || !row.scene) throw new ApiError('DESIGN_ROOM_REQUIRED');
    return upgradeScene(DesignSceneAny.parse(json(row.scene)));
  }

  private rows(me: string, id: string): Promise<RunRow[]> {
    return this.handle.sql<RunRow[]>`
      SELECT r.id, r.status::text AS status, r.error_code, r.progress->>'stage' AS stage, r.created_at,
             r.params->'source' AS source, r.output->'direction' AS direction,
             o.id AS output_id, f.id AS file_id, rf.id AS reference_file_id, o.checks, o.kept
        FROM ai_runs r
        LEFT JOIN ai_run_outputs o ON o.run_id = r.id AND o.variant_index = 0
        LEFT JOIN files f ON f.id = o.file_id AND f.deleted_at IS NULL
        LEFT JOIN files rf ON rf.id = r.input_file_ids[1] AND rf.deleted_at IS NULL
       WHERE r.user_id = ${me} AND r.capability = 'plan_render' AND r.deleted_at IS NULL
         AND r.params->>'kind' = ${ROOM_VISUAL_KIND} AND r.params->>'design_id' = ${id}
       ORDER BY r.created_at DESC, r.id
       LIMIT ${LIST_MAX}`;
  }

  async create(actor: UserActor, id: string, body: RoomVisualRequest): Promise<RoomVisualResult> {
    await this.assertOn();
    const row = await this.project(actor.userId, id);
    const saved = this.sceneOf(row);
    if (row.current_version !== body.version)
      throw new ApiError('DESIGN_VERSION_CONFLICT', { current_version: row.current_version });

    const scene = body.layout ? upgradeScene(body.layout) : saved;
    if (body.layout && shellOf(scene) !== shellOf(saved))
      throw new ApiError('VALIDATION_FAILED', { field: 'layout', reason: 'another_room' });
    const hash = sceneHash(scene);

    // A named view is worked out here from the room; only a view the member turned to by hand is
    // taken from the request, and it must stand inside the room.
    const asked = body.camera;
    let camera: RoomCameraView | undefined;
    if (!asked) camera = viewsOf(scene)[0]?.camera;
    else if (asked.id === 'free') {
      const problem = freeCameraProblem(scene, asked);
      if (problem) throw new ApiError('VALIDATION_FAILED', { field: 'camera', reason: problem });
      camera = {
        ...asked,
        label: 'Your own view',
        eye: asked.eye.map(Math.round) as RoomCameraView['eye'],
        target: asked.target.map(Math.round) as RoomCameraView['target'],
        fov_deg: Math.round(asked.fov_deg),
      };
    } else camera = roomCameras(scene).find((c) => c.id === asked.id);
    if (!camera) throw new ApiError('VALIDATION_FAILED', { field: 'camera', reason: 'blocked' });

    const earlier = await this.rows(actor.userId, id);
    const sources = earlier.map((r) => RoomVisualSource.safeParse(json(r.source)).data ?? null);
    // The finishes and light of the newest picture of this room are kept, so every view of it shows
    // the same room. A choice is carried only where the room still has none recorded.
    let direction: RoomDirection | null = null;
    const carried: Record<string, string> = {};
    for (const [i, r] of earlier.entries()) {
      const d = RoomDirection.safeParse(json(r.direction)).data;
      if (r.status !== 'done' || !d) continue;
      if (!direction && sources[i]?.scene_hash === hash) direction = d;
      for (const m of d.materials) if (m.applied) carried[m.target] ??= m.material_id;
    }
    const key = sha256(
      canonicalJson({
        engine: ROOM_VISUAL_ENGINE,
        hash,
        eye: camera.eye,
        target: camera.target,
        fov: camera.fov_deg,
        light: body.light ?? null,
      }),
    );
    const same = earlier.filter((_, i) => sources[i]?.visual_key === key);
    const live = same.find(
      (r) =>
        ['queued', 'running', 'partial'].includes(r.status) || (!body.again && r.file_id !== null),
    );
    if (live) return { run_id: live.id, status: live.status, replayed: true };

    const source: RoomVisualSource = {
      engine: ROOM_VISUAL_ENGINE,
      design_id: id,
      version: body.version,
      unsaved: hash !== sceneHash(saved),
      scene_hash: hash,
      scene,
      camera,
      light: body.light ?? null,
      visual_key: key,
      carried,
      direction,
    };
    const run = await this.gateway.createRun(actor, {
      capability: 'plan_render',
      inputFileIds: [],
      promptVersion: ROOM_VISUAL_PROMPT_VERSION,
      params: { kind: ROOM_VISUAL_KIND, design_id: id, concepts: 1, aspect: '3:2', source },
      // At most 64 characters. A double press is one run; asking again after a picture or a failure is a new one.
      nonce: `${key.slice(0, 48)}:${same.length}`,
    });
    const [now] = await this.handle.sql<{ status: RoomVisualResult['status'] }[]>`
      SELECT status::text AS status FROM ai_runs WHERE id = ${run.runId}`;
    return { run_id: run.runId, status: now?.status ?? 'queued', replayed: run.replayed };
  }

  async list(actor: UserActor, id: string): Promise<RoomVisualList> {
    await this.assertOn();
    const row = await this.project(actor.userId, id);
    const [rows, limits] = await Promise.all([
      this.rows(actor.userId, id),
      this.settings.getOptional(SETTING.aiLimits.key, SETTING.aiLimits.schema),
    ]);
    const now = row.scene && row.current_version > 0 ? sceneHash(this.sceneOf(row)) : null;
    const limit = limits?.plan_render;
    const left = limit
      ? Math.max(
          0,
          limit.count -
            (await this.gateway.usedInPeriod(actor.userId, 'plan_render', limit.period_days)).count,
        )
      : null;
    const assumed = new Map<string, string[]>();
    const items: RoomVisualItem[] = [];
    for (const r of rows) {
      const source = RoomVisualSource.safeParse(json(r.source)).data;
      if (!source) continue;
      let assumptions = assumed.get(source.scene_hash);
      if (!assumptions) {
        assumptions = roomModel(source.scene).assumptions.slice(0, 12);
        assumed.set(source.scene_hash, assumptions);
      }
      const checks = RoomVisualOutputChecks.safeParse(json(r.checks)).data ?? null;
      items.push({
        run_id: r.id,
        status: r.status,
        error_code: r.error_code,
        stage: ROOM_VISUAL_STAGES.find((s) => s === r.stage) ?? null,
        created_at: new Date(r.created_at).toISOString(),
        version: source.version,
        unsaved: source.unsaved,
        camera: source.camera,
        light: source.light,
        label: ROOM_VISUAL_LABEL,
        output_id: r.output_id,
        file_id: r.file_id,
        reference_file_id: r.reference_file_id,
        direction: RoomDirection.safeParse(json(r.direction)).data ?? source.direction,
        checks: checks?.room_visual ?? null,
        assumptions,
        saved: r.kept === true,
        current: source.scene_hash === now,
      });
    }
    return { version: row.current_version, items, left };
  }

  /**
   * One change in the member's words. Claude answers typed steps that name things; `applyChange`
   * works out each place and runs the room's rules; a change that holds is saved as a new version
   * through the same save as the editor. The picture is made again by the app from that version.
   */
  async change(actor: UserActor, id: string, body: RoomChangeRequest): Promise<RoomChangeResult> {
    await this.assertOn();
    const row = await this.project(actor.userId, id);
    const scene = this.sceneOf(row);
    if (row.current_version !== body.base_version)
      throw new ApiError('DESIGN_VERSION_CONFLICT', { current_version: row.current_version });

    const { route, consentVersion } = await this.gateway.preflight(actor, 'design_assistant');
    const [limits, envelope, routes, providers] = await Promise.all([
      this.settings.getOptional(SETTING.aiLimits.key, SETTING.aiLimits.schema),
      this.settings.getOptional(SETTING.aiEnvelope.key, SETTING.aiEnvelope.schema),
      this.settings.get(SETTING.aiRoutes.key, SETTING.aiRoutes.schema),
      this.settings.get(SETTING.aiProviders.key, SETTING.aiProviders.schema),
    ]);
    const limit = limits?.design_assistant;
    const periodDays = limit?.period_days ?? 30;
    const used = await this.gateway.usedInPeriod(actor.userId, 'design_assistant', periodDays);
    if (limit && used.count >= limit.count)
      throw new ApiError('AI_LIMIT_REACHED', { reset_at: used.resetAt.toISOString() });
    if (await this.gateway.envelopeReached(envelope))
      throw new ApiError('AI_DISABLED', { reason: 'paused' });
    if (routes.design_assistant && !this.gateway.setUp(routes.design_assistant))
      throw new ApiError('AI_DISABLED', { reason: 'not_set_up' });
    let resolved;
    try {
      resolved = this.registry.resolve('design_assistant', routes, providers);
    } catch {
      throw new ApiError('AI_DISABLED', { reason: 'no_adapter' });
    }
    const [prompt] = await this.handle.sql<{ system: string; template: string }[]>`
      SELECT system, template FROM ai_prompts
       WHERE capability = 'design_assistant' AND version = ${ROOM_CHANGE_PROMPT_VERSION}`;
    if (!prompt) throw new ApiError('AI_DISABLED', { reason: 'not_set_up' });

    const rules = this.live.forScene(scene);
    const clean = (t: string) => stripPii(t).text.replaceAll('>>>', '').trim();
    const words = clean([body.earlier?.text, body.text].filter(Boolean).join('. '));
    const rest = [
      `Pieces that can be added: ${DEMO_LIBRARY.map((i) => `${i.id} (${i.label})`).join(', ')}.`,
      ...(body.camera ? [`The member is looking at the room ${body.camera.label}.`] : []),
      ...(body.earlier
        ? [
            `The member first asked: <<<${clean(body.earlier.text)}>>>`,
            `You asked back: <<<${clean(body.earlier.reply)}>>>`,
            'The request below is the answer. Read the two together as one request.',
          ]
        : []),
      `The request: <<<${clean(body.text)}>>>`,
    ].join('\n\n');
    // A very full room is cut here, never the request at the end.
    const facts = visualFacts(scene, validateScene(scene, { rules }), viewsOf(scene));
    const userText = [
      prompt.template,
      facts.slice(0, USER_TEXT_MAX - prompt.template.length - rest.length - 4),
      rest,
    ].join('\n\n');
    const req = {
      capability: 'design_assistant' as const,
      model_id: resolved.modelId,
      prompt_version: ROOM_CHANGE_PROMPT_VERSION,
      system: prompt.system,
      user_text: userText,
      images: [],
      schema: ROOM_CHANGE_JSON_SCHEMA,
      max_output_tokens: 700,
    };
    const params = {
      project_id: id,
      kind: 'room_change',
      user_text: words,
      injection_suspected: INJECTION_RE.test(words),
    };
    const started = Date.now();
    const run = await CapabilityRun.start(
      { sql: this.handle.sql, gateway: this.gateway, settings: this.settings },
      {
        userId: actor.userId,
        capability: 'design_assistant',
        promptVersion: ROOM_CHANGE_PROMPT_VERSION,
        inputHash: AiGatewayService.inputHash([], { project_id: id }, words),
        consentVersion,
        route,
        estimatePaise: estimateCall(resolved, 'generateText', req),
      },
    );
    try {
      let res;
      try {
        res = await run.call({
          resolved,
          op: 'generateText',
          req,
          timeoutMs: CHANGE_TIMEOUT_MS,
          timeoutMessage: 'room_change_timeout',
          validate: (o) => RoomChangeAnswer.parse(o),
        });
      } catch (err) {
        if (!(err instanceof CapabilityOutputInvalid))
          throw new ApiError('AI_DISABLED', { reason: 'unavailable' });
        res = null;
      }
      const answer = res ? RoomChangeAnswer.parse(res.raw) : null;
      const result = answer
        ? await this.apply(actor, id, body, scene, answer, rules)
        : this.unclear(body.base_version);
      const answered = res;
      if (answered)
        await this.handle.sql.begin(async (tx) => {
          const runId = await run.finish(tx as never, {
            status: 'done',
            provider: answered.provider,
            model_id: answered.model_id,
            region: answered.region,
            answered_model: answered.answered_model,
            params,
            output: { steps: answer!.steps, outcome: result.outcome, version: result.version },
            tokens_in: answered.usage.tokens_in,
            tokens_out: answered.usage.tokens_out,
            cost_paise: answered.cost_paise,
            error_code: null,
            started,
          });
          await tx`INSERT INTO ai_run_outputs (run_id, variant_index) VALUES (${runId}, 0)`;
          const periodMs = periodDays * 86_400_000;
          const start = new Date(Math.floor(Date.now() / periodMs) * periodMs)
            .toISOString()
            .slice(0, 10);
          await tx`
            INSERT INTO ai_usage (user_id, capability, period_start, count)
            VALUES (${actor.userId}, 'design_assistant', ${start}::date, 1)
            ON CONFLICT (user_id, capability, period_start) DO UPDATE SET count = ai_usage.count + 1`;
        });
      return result;
    } finally {
      await run.settle();
    }
  }

  private unclear(version: number, reply?: string): RoomChangeResult {
    return {
      outcome: 'unclear',
      reply:
        reply ??
        'Tatva AI could not tell what to change. Name one thing, such as the sofa, and what you want.',
      done: [],
      findings: [],
      version,
      light: null,
      camera_id: null,
    };
  }

  private async apply(
    actor: UserActor,
    id: string,
    body: RoomChangeRequest,
    scene: DesignSceneV2,
    answer: RoomChangeAnswer,
    rules: ReturnType<LiveRulesService['forScene']>,
  ): Promise<RoomChangeResult> {
    // A model's sentence never carries a size or a price to the member.
    const said = /\d|₹/.test(answer.reply) ? null : answer.reply;
    if (answer.unclear || answer.steps.length === 0)
      return this.unclear(body.base_version, said ?? undefined);
    const out = applyChange(scene, answer.steps, rules);
    const line = (s: string, n: number) => s.slice(0, n);
    if (!out.ok)
      return {
        outcome: 'refused',
        reply: line(out.reason, 600),
        done: [],
        findings: out.findings.map((f) => line(f, 300)).slice(0, 8),
        version: body.base_version,
        light: null,
        camera_id: null,
      };
    let version = body.base_version;
    if (out.changed) {
      const project = await this.design.save(actor, id, {
        base_version: body.base_version,
        scene: upgradeScene(out.scene),
      });
      version = project.version;
    }
    return {
      outcome: out.changed ? 'changed' : 'view',
      reply: said ?? (out.changed ? 'Done. Your room is updated.' : 'Here is that view.'),
      done: out.done.map((d) => line(d, 200)).slice(0, 8),
      findings: out.findings.map((f) => line(f, 300)).slice(0, 8),
      version,
      light: out.light,
      camera_id: out.camera_id,
    };
  }
}
