import { createHash, randomUUID } from 'node:crypto';
import {
  MEASUREMENT_RE,
  MONEY_RE,
  PART_PLACE_METHOD,
  PART_PLACE_WIDTH,
  anthropicPaise,
  partPlaces,
  rgbToGrey,
  type PartPlace,
  type ResolvedRoute,
} from '@tatva/ai';
import {
  AiProviderError,
  AiCapabilitiesSetting,
  ROOM_DIRECTION_JSON_SCHEMA,
  ROOM_DIRECTION_PROMPT_VERSION,
  ROOM_LOOK_JSON_SCHEMA,
  ROOM_VISUAL_CHECK_PROMPT_VERSION,
  ROOM_VISUAL_KIND,
  ROOM_VISUAL_MAX_PICTURES,
  ROOM_VISUAL_SIZE,
  RoomDirectionAnswer,
  RoomVisualLook,
  RoomVisualSource,
  type AiCapability,
  type AiFileRef,
  type AiProvider,
  type AiRunErrorCode,
  type AiRunStatus,
  type ImageConcept,
  type ImageEditRequest,
  type RoomDirection,
  type RoomPartCheck,
  type RoomVisualChecks,
  type RoomVisualOutputChecks,
  type RoomVisualStage,
  type StructuredRequest,
  type StructuredResult,
} from '@tatva/contracts';
import {
  acceptDirection,
  codeDirection,
  correctionWords,
  dressScene,
  partOutlines,
  pictureWords,
  plainLabel,
  renderPlan,
  renderRoom,
  roomModel,
  validateScene,
  viewsOf,
  visualFacts,
  type PartOutline,
  type RoomRender,
} from '@tatva/design';
import sharp from 'sharp';
import { storeAiOutput } from '../media/ai-output';
import { switchOn } from '../switch-on';
import { rgbOf } from '../media/composite';
import { fitImageRequest } from './fit-request';
import { renderDelivered } from './plan-picture';
import { moderateStored } from './run';
import { aiSettings, readSetting } from './settings';
import { JSON_ONLY, malformedReason, type WorkspaceRunContext } from './workspace-generate';

/**
 * Room to real: one `plan_render` run that makes a Tatva AI visual idea of a stored room. The room
 * in `params.source.scene` is drawn exactly by code; Claude chooses finishes and light from closed
 * lists; the image model makes that drawing look real; code then measures whether every wall, door,
 * window and piece is still where the drawing has it, Claude looks for things added or changed, and
 * one targeted correction is made when something is wrong. The picture that follows the room best is
 * stored with its checks, beside the drawing it was made from. The room itself is never written.
 */
export function isRoomVisual(cap: AiCapability, params: Record<string, unknown>): boolean {
  return cap === 'plan_render' && params.kind === ROOM_VISUAL_KIND;
}

/** No correction starts after this much of the run's time. */
const CORRECTION_LATEST_MS = 170_000;
const PLAN_SIZE = { width: 640, height: 960 };

export type RoomVisualContext = Pick<
  WorkspaceRunContext,
  | 'deps'
  | 'runId'
  | 'userId'
  | 'promptVersion'
  | 'params'
  | 'route'
  | 'test'
  | 'finish'
  | 'event'
  | 'progress'
  | 'attempt'
  | 'mapError'
>;

/** How long one picture may take before it is asked for again. */
const PICTURE_PATIENCE_MS = 75_000;
async function inGoodTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  work.catch(() => undefined);
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new AiProviderError('timeout', 'picture_slow')),
          PICTURE_PATIENCE_MS,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const png = (r: RoomRender): Promise<Buffer> =>
  sharp(Buffer.from(r.rgb.buffer, r.rgb.byteOffset, r.rgb.length), {
    raw: { width: r.width, height: r.height, channels: 3 },
  })
    .png({ compressionLevel: 6 })
    .toBuffer();

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** The exact drawing, kept as the member's own private file so layout and picture can be compared. */
async function storeReference(ctx: RoomVisualContext, body: Buffer): Promise<string> {
  const id = randomUUID();
  const key = `files/${id}/original.png`;
  // The copy the phone asks for by name, beside the exact one.
  const displayKey = `files/${id}/display.jpg`;
  const display = await sharp(body).jpeg({ quality: 88 }).toBuffer();
  const { width_px: w, height_px: h } = ROOM_VISUAL_SIZE;
  try {
    await ctx.deps.storage.write(key, body, 'image/png');
    await ctx.deps.storage.write(displayKey, display, 'image/jpeg');
    await ctx.deps.sql.begin(async (tx) => {
      await tx`
        INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, sniffed_mime, size_bytes,
                           width, height, sha256, variants, variants_meta, scan_status, moderation_status,
                           exif_stripped, upload_completed_at, source_kind)
        VALUES (${id}, ${ctx.userId}, 'ai_input', 'private', ${key}, 'image/png', 'image/png', ${body.length},
                ${w}, ${h}, ${sha256(body)}, ${JSON.stringify({ original: key, display: displayKey })}::jsonb,
                ${JSON.stringify({ original: { w, h, bytes: body.length }, display: { w, h, bytes: display.length } })}::jsonb,
                'clean', 'approved', true, now(), 'user_upload')`;
      // Retention and "delete this run" follow a run's input files, so the drawing goes with it.
      await tx`UPDATE ai_runs SET input_file_ids = ARRAY[${id}]::uuid[] WHERE id = ${ctx.runId}`;
    });
  } catch (err) {
    for (const k of [key, displayKey]) await ctx.deps.storage.remove(k).catch(() => undefined);
    throw err;
  }
  return id;
}

interface Spent {
  tokensIn: number;
  tokensOut: number;
  cost: number;
}

/** One structured Claude call on its own capability's route; null with a reason when it cannot. */
async function ask<T>(
  ctx: RoomVisualContext,
  o: {
    capability: 'design_spec' | 'room_check';
    version: string;
    step: string;
    text: string;
    schema: Record<string, unknown>;
    images: () => Promise<AiFileRef[]>;
    maxTokens: number;
    parse: (v: unknown) => T | null;
    spent: Spent;
  },
): Promise<T | null> {
  const { sql, registry } = ctx.deps;
  const at = Date.now();
  const skip = async (reason: string) => {
    await ctx.event(o.step, at, 'fallback', { detail: { reason } });
    return null;
  };
  const caps = (await readSetting(sql, 'ai.capabilities', AiCapabilitiesSetting).catch(
    () => undefined,
  )) as Record<string, boolean> | undefined;
  if (caps?.[o.capability] !== true) return skip('capability_off');
  let route: ResolvedRoute;
  try {
    const [routes, providers] = await Promise.all([
      aiSettings.routes(sql),
      aiSettings.providers(sql),
    ]);
    route = registry.resolve(o.capability, routes, providers);
  } catch {
    return skip('no_route');
  }
  const [row] = await sql<{ system: string; template: string }[]>`
    SELECT system, template FROM ai_prompts
     WHERE capability = ${o.capability}::ai_capability AND version = ${o.version}`;
  if (!row) return skip('no_prompt');
  let reason = 'shape';
  for (let i = 0; i < 2; i++) {
    const req: StructuredRequest = {
      capability: o.capability,
      model_id: route.modelId,
      prompt_version: o.version,
      system: i === 0 ? row.system : `${row.system}${JSON_ONLY}`,
      user_text: `${row.template}\n\n${o.text}`.slice(0, 8000),
      images: [],
      schema: o.schema,
      max_output_tokens: o.maxTokens,
    };
    try {
      const { result, provider } = await ctx.attempt<StructuredResult>(
        o.step,
        async (p: AiProvider) => {
          const model_id =
            p === route.fallback ? (route.fallbackModelId ?? route.modelId) : route.modelId;
          const images = await o.images();
          return images.length
            ? p.analyseImage({ ...req, model_id, images })
            : p.generateText({ ...req, model_id });
        },
        undefined,
        route,
      );
      o.spent.tokensIn += result.usage.tokens_in;
      o.spent.tokensOut += result.usage.tokens_out;
      // The tokens it used, not the most it could have used, where the price list is known.
      o.spent.cost +=
        provider.name === 'anthropic'
          ? anthropicPaise(route.modelId, result.usage.tokens_in, result.usage.tokens_out)
          : provider.estimate('generateText', req).paise;
      const value = o.parse(result.output);
      if (value) return value;
    } catch (err) {
      const malformed = malformedReason(err);
      if (!malformed) return skip(ctx.mapError(err).code);
      o.spent.cost += route.primary.estimate('generateText', req).paise;
      reason = malformed;
    }
  }
  return skip(reason);
}

/** What the picture must be judged on, in words for Claude: the parts by id, then the finishes. */
export function lookText(
  scene: RoomVisualSource['scene'],
  outlines: readonly PartOutline[],
  direction: RoomDirection,
): string {
  const parts = outlines.filter((o) => o.kind !== 'structure');
  const dressed = dressScene(scene, direction);
  const finish = (id: string) => dressed.objects.find((o) => o.id === id)?.material_id ?? null;
  return [
    `Parts in this view: ${parts.map((p) => `${p.id} = ${p.kind} "${p.label}"${finish(p.id) ? `, finish ${finish(p.id)}` : ''}`).join('; ') || 'none'}.`,
    `Floor ${dressed.room.floor_material_id ?? 'not set'}, walls ${dressed.room.wall_material_id ?? 'not set'}, ceiling ${dressed.ceiling.material_id ?? 'not set'}.`,
  ].join('\n');
}

/**
 * One answer from the measuring and the look together. Code decides where a part is; Claude decides
 * what it is. Where they disagree about a place the part is "unclear", never quietly passed.
 */
export function judge(
  outlines: readonly PartOutline[],
  places: readonly PartPlace[] | null,
  look: RoomVisualLook | null,
  delivered: boolean,
  pictures: number,
): { checks: RoomVisualChecks; problems: string[] } {
  const place = new Map((places ?? []).map((p) => [p.id, p]));
  const seen = new Map((look?.parts ?? []).map((p) => [p.id, p]));
  const parts: RoomPartCheck[] = outlines
    .filter((o) => o.kind !== 'structure')
    .map((o) => {
      const c = place.get(o.id);
      const l = seen.get(o.id);
      const code = c?.state ?? 'unclear';
      let state: RoomPartCheck['state'];
      if (code === 'out_of_view') state = 'out_of_view';
      else if (l?.state === 'changed') state = 'changed';
      else if (code === 'in_place') state = l?.state === 'missing' ? 'unclear' : 'in_place';
      else if (code === 'moved')
        state = l ? (l.state === 'in_place' ? 'unclear' : l.state) : 'moved';
      else state = l?.state ?? 'unclear';
      return {
        id: o.id.slice(0, 80),
        label: o.label.slice(0, 80),
        kind: o.kind as RoomPartCheck['kind'],
        state,
        outline_match: c?.match ?? null,
        chance_match: c?.chance ?? null,
        shift: c?.shift ?? null,
        seen_by: c && l ? 'both' : l ? 'tatva_ai' : 'code',
        note: state === 'in_place' ? '' : (l?.note ?? ''),
      };
    });
  const s = place.get('structure');
  const wallsMoved = s?.state === 'moved' && look?.walls_same !== true;
  const structure: RoomVisualChecks['structure'] = {
    state:
      wallsMoved || (look && (!look.walls_same || !look.same_camera) && s?.state !== 'in_place')
        ? 'changed'
        : s?.state === 'in_place'
          ? 'in_place'
          : 'unclear',
    outline_match: s?.match ?? null,
    chance_match: s?.chance ?? null,
    note: look && !look.walls_same ? look.walls_note : '',
  };
  const wrong = parts.filter((p) => ['moved', 'missing', 'changed'].includes(p.state));
  const visible = parts.filter((p) => p.state !== 'out_of_view');
  const unclear = visible.filter((p) => p.state === 'unclear').length;
  const extras = look?.extras ?? [];
  const name = (p: RoomPartCheck) => (p.kind === 'piece' ? plainLabel(p.label) : p.kind);
  const problems = [
    ...(structure.state === 'changed'
      ? ['the walls, corners or camera were not where the drawing has them']
      : []),
    ...wrong.map((p) =>
      p.state === 'missing'
        ? `the ${name(p)} was missing`
        : p.state === 'moved'
          ? `the ${name(p)} was not where the drawing has it`
          : `the ${name(p)} did not have the shape or kind drawn`,
    ),
    ...extras.map((e) => `something was added that is not in the drawing (${e})`),
    ...(look?.materials_wrong ?? []).map((m) => `a finish was wrong (${m})`),
  ].slice(0, 8);
  return {
    problems,
    checks: {
      method: PART_PLACE_METHOD,
      verdict:
        !places || !delivered
          ? 'not_checked'
          : structure.state === 'changed' ||
              wrong.length > 0 ||
              extras.length > 0 ||
              unclear * 2 > visible.length
            ? 'loose'
            : 'close',
      render_delivered: delivered,
      structure,
      parts,
      extras,
      materials: look?.materials_wrong ?? [],
      looked: look !== null,
      pictures,
    },
  };
}

/** How far a picture is from the room; the lower one is kept. */
export const badness = (c: RoomVisualChecks): number =>
  (c.structure.state === 'changed' ? 5 : 0) +
  c.parts.reduce(
    (n, p) =>
      n +
      (p.state === 'missing' || p.state === 'moved'
        ? 3
        : p.state === 'changed'
          ? 2
          : p.state === 'unclear'
            ? 0.5
            : 0),
    0,
  ) +
  c.extras.length * 1.5 +
  c.materials.length * 0.5;

/** The instruction: the row's fixed words, the room in words, then any correction. No sizes. */
export function roomInstruction(fixed: string, room: string, correction: string): string | null {
  if (/\d/.test(room) || MEASUREMENT_RE.test(room) || MONEY_RE.test(room)) return null;
  // Only plain words from a check go back to the image model.
  const safe = /\d/.test(correction) || MONEY_RE.test(correction) ? '' : correction;
  const all = [fixed.trim(), room, safe].filter(Boolean).join(' ');
  return all.length <= 4000 ? all : `${fixed.trim()} ${room}`.slice(0, 4000);
}

export async function runRoomVisual(
  ctx: RoomVisualContext,
): Promise<{ status: AiRunStatus; error_code?: AiRunErrorCode }> {
  const { deps, runId } = ctx;
  const { sql, storage } = deps;
  const started = Date.now();
  const stage = (s: RoomVisualStage) => ctx.progress({ stage: s });
  const temp: string[] = [];
  const spent: Spent = { tokensIn: 0, tokensOut: 0, cost: 0 };
  let used: AiProvider = ctx.route.primary;
  let model = ctx.route.modelId;
  const notes: string[] = [];
  const seeds: (number | null)[] = [];
  let direction: RoomDirection | null = null;
  let pictures = 0;
  const end = (f: {
    status: AiRunStatus;
    error_code?: AiRunErrorCode | null;
    imagesOut?: number;
  }) =>
    ctx.finish({
      ...f,
      output: { notes: [...new Set(notes)], seed_used: seeds, direction, pictures },
      provider: used.name,
      model,
      region: ctx.route.region,
      tokensIn: spent.tokensIn,
      tokensOut: spent.tokensOut,
      cost: spent.cost,
    });
  /** The person cancelled, or staff switched room pictures off: nothing more is sent or paid for. */
  const stopped = async () => {
    if (!(await switchOn(sql, 'room_visualise'))) return true;
    const [c] = await sql<{ cancel_requested_at: unknown }[]>`
      SELECT cancel_requested_at FROM ai_runs WHERE id = ${runId}`;
    return Boolean(c?.cancel_requested_at);
  };
  const put = async (name: string, body: Buffer, mime: string) => {
    const key = `ai-port/${runId}/${name}`;
    temp.push(key);
    await storage.write(key, body, mime);
    return key;
  };

  try {
    // The switch may have gone off while the run waited in the queue.
    if (await stopped()) return await end({ status: 'cancelled', error_code: 'CANCELLED' });
    await stage('understanding');
    const parsed = RoomVisualSource.safeParse(ctx.params.source);
    const [row] = await sql<{ template: string }[]>`
      SELECT template FROM ai_prompts
       WHERE capability = 'plan_render' AND version = ${ctx.promptVersion}`;
    if (!parsed.success || !row)
      return await end({ status: 'failed', error_code: 'INPUT_UNAVAILABLE' });
    const source = parsed.data;

    await stage('measuring');
    let at = Date.now();
    const report = validateScene(source.scene);
    await ctx.event('room_measured', at, 'ok', {
      detail: { errors: report.errors, warnings: report.warnings },
    });

    await stage('building');
    at = Date.now();
    const views = viewsOf(source.scene);
    await ctx.event('room_built', at, 'ok', { detail: { views: views.length } });

    await stage('styling');
    direction = source.direction;
    if (!direction) {
      const answer = await ask(ctx, {
        capability: 'design_spec',
        version: ROOM_DIRECTION_PROMPT_VERSION,
        step: 'room_direction',
        text: visualFacts(source.scene, report, views),
        schema: ROOM_DIRECTION_JSON_SCHEMA,
        images: () => Promise.resolve([]),
        maxTokens: 2500,
        parse: (v) => RoomDirectionAnswer.safeParse(v).data ?? null,
        spent,
      });
      if (answer) {
        const a = acceptDirection(source.scene, answer, source.carried);
        direction = a.direction;
        if (a.dropped.length)
          await ctx.event('room_direction_checked', Date.now(), 'ok', {
            detail: { dropped: a.dropped.slice(0, 12) },
          });
      } else direction = codeDirection(source.scene, source.carried);
    }
    const light = source.light ?? direction.light;

    at = Date.now();
    const dressed = dressScene(source.scene, direction);
    const roomNow = roomModel(dressed);
    const drawing = renderRoom(roomNow, source.camera, {
      width: ROOM_VISUAL_SIZE.width_px,
      height: ROOM_VISUAL_SIZE.height_px,
    });
    const checkHeight = Math.round(
      (PART_PLACE_WIDTH * ROOM_VISUAL_SIZE.height_px) / ROOM_VISUAL_SIZE.width_px,
    );
    const small = renderRoom(roomNow, source.camera, {
      width: PART_PLACE_WIDTH,
      height: checkHeight,
      smooth: false,
    });
    const outlines = partOutlines(small);
    const plan = renderPlan(roomNow, PLAN_SIZE);
    const [drawingPng, planPng] = await Promise.all([png(drawing), png(plan)]);
    const referenceId = await storeReference(ctx, drawingPng);
    const referenceKey = `files/${referenceId}/original.png`;
    const planKey = await put('plan.png', planPng, 'image/png');
    await ctx.event('room_drawn', at, 'ok', {
      detail: { reference: referenceId, parts: outlines.length },
    });
    const ref = async (
      key: string,
      body: Buffer,
      mime: AiFileRef['mime'],
      size: { width: number; height: number },
      id: string,
    ): Promise<AiFileRef> => ({
      file_id: id,
      url: (await storage.signedRead(key, mime)).url,
      mime,
      ...size,
      sha256: sha256(body),
    });
    const full = { width: ROOM_VISUAL_SIZE.width_px, height: ROOM_VISUAL_SIZE.height_px };
    const drawingRef = () => ref(referenceKey, drawingPng, 'image/png', full, referenceId);
    const planId = randomUUID();
    const roomWords = pictureWords(source.scene, direction, light, small);

    let best: { concept: ImageConcept; checks: RoomVisualChecks; model: string } | null = null;
    let correction = '';
    for (let i = 0; i < ROOM_VISUAL_MAX_PICTURES; i++) {
      if (await stopped()) {
        if (best) break;
        return await end({ status: 'cancelled', error_code: 'CANCELLED', imagesOut: pictures });
      }
      const instruction = roomInstruction(row.template, roomWords, correction);
      if (!instruction)
        return await end({ status: 'blocked_policy', error_code: 'POLICY_BLOCKED' });
      await stage('generating');
      let callDetail: Record<string, unknown> | undefined;
      let req: ImageEditRequest | undefined;
      let concept: ImageConcept | undefined;
      let sent: string[] = [];
      try {
        const draw = (step: string) =>
          ctx.attempt(
            step,
            async (p) => {
              const raw: ImageEditRequest = {
                capability: 'plan_render',
                model_id:
                  p === ctx.route.fallback
                    ? (ctx.route.fallbackModelId ?? ctx.route.modelId)
                    : ctx.route.modelId,
                prompt_version: ctx.promptVersion,
                instruction,
                images: [
                  { ...(await drawingRef()), role: 'base' },
                  {
                    ...(await ref(planKey, planPng, 'image/png', PLAN_SIZE, planId)),
                    role: 'reference_layout',
                  },
                ],
                concepts: 1,
                output: { aspect: '3:2' },
                ...(ctx.test ? { test: ctx.test } : {}),
              };
              const fitted = fitImageRequest(raw, p.features);
              const asked = fitted.req;
              req = asked;
              callDetail = { model: asked.model_id, notes: fitted.notes };
              const out = await inGoodTime(p.editImage(asked));
              const all = [...fitted.notes, ...out.notes];
              callDetail = { model: out.model_id, notes: all, seed_used: out.seed_used };
              return { ...out, notes: all };
            },
            () => callDetail,
          );
        // A picture usually takes about half a minute. One that hangs is asked for once more, not
        // waited for; the first may still be charged, so it is counted.
        const { result, provider } = await draw(`room_picture_${i + 1}`).catch((err: unknown) => {
          if (ctx.mapError(err).code !== 'TIMED_OUT') throw err;
          if (req) spent.cost += ctx.route.primary.estimate('editImage', req).paise;
          return draw(`room_picture_${i + 1}_again`);
        });
        used = provider;
        model = result.model_id;
        spent.tokensIn += result.usage.tokens_in;
        if (req) spent.cost += provider.estimate('editImage', req).paise;
        sent = result.notes;
        notes.push(...result.notes);
        seeds.push(result.seed_used);
        concept = result.concepts[0];
      } catch (err) {
        // A failed correction keeps the first picture.
        if (best) break;
        const f = ctx.mapError(err);
        return await end({ status: f.status, error_code: f.code });
      }
      if (!concept) {
        if (best) break;
        return await end({ status: 'failed', error_code: 'EMPTY_OUTPUT' });
      }
      pictures += 1;

      await stage('checking');
      at = Date.now();
      const bytes = Buffer.from(concept.bytes);
      let places: PartPlace[] | null = null;
      try {
        const px = await rgbOf(bytes, { width: PART_PLACE_WIDTH, height: checkHeight });
        places = partPlaces(
          outlines,
          rgbToGrey({
            width: px.width,
            height: px.height,
            data: new Uint8Array(px.data.buffer, px.data.byteOffset, px.data.length),
          }),
        );
      } catch {
        places = null;
      }
      // A smaller copy is enough to look at, and costs less to read.
      const forLook = await sharp(bytes)
        .resize({ width: 1024, withoutEnlargement: true })
        .jpeg({ quality: 88 })
        .toBuffer({ resolveWithObject: true });
      const lookKey = await put(`look-${i + 1}.jpg`, forLook.data, 'image/jpeg');
      const look = await ask(ctx, {
        capability: 'room_check',
        version: ROOM_VISUAL_CHECK_PROMPT_VERSION,
        step: 'room_look',
        text: lookText(source.scene, outlines, direction),
        schema: ROOM_LOOK_JSON_SCHEMA,
        images: async () => [
          await drawingRef(),
          await ref(
            lookKey,
            forLook.data,
            'image/jpeg',
            { width: forLook.info.width, height: forLook.info.height },
            randomUUID(),
          ),
        ],
        maxTokens: 2500,
        parse: (v) => RoomVisualLook.safeParse(v).data ?? null,
        spent,
      });
      const { checks, problems } = judge(outlines, places, look, renderDelivered(sent), pictures);
      await ctx.event('room_checked', at, checks.verdict, {
        detail: {
          structure: checks.structure,
          parts: checks.parts.map((p) => [p.id, p.state, p.outline_match, p.chance_match, p.shift]),
          extras: checks.extras,
          looked: checks.looked,
        },
      });
      if (!best || badness(checks) < badness(best.checks)) best = { concept, checks, model };
      if (checks.verdict !== 'loose' || problems.length === 0) break;
      if (Date.now() - started > CORRECTION_LATEST_MS) break;
      correction = correctionWords(problems);
    }

    const chosen = best!;
    const stored = await storeAiOutput(deps, {
      runId,
      ownerUserId: ctx.userId,
      variantIndex: 0,
      concept: chosen.concept,
      sourceFileId: referenceId,
      provider: used.name,
      model: chosen.model,
    });
    await moderateStored(deps, runId, stored, 'moderating:1', ctx.event);
    const checks: RoomVisualOutputChecks = {
      room_visual: { ...chosen.checks, pictures },
      reference_file_id: referenceId,
    };
    await sql`UPDATE ai_run_outputs SET checks = ${JSON.stringify(checks)}::jsonb
               WHERE run_id = ${runId} AND variant_index = 0`;
    return await end({ status: 'done', imagesOut: pictures });
  } catch (err) {
    const f = ctx.mapError(err);
    return await end({ status: f.status, error_code: f.code, imagesOut: pictures });
  } finally {
    for (const key of temp) await storage.remove(key).catch(() => undefined);
  }
}
