import { createHash, randomUUID } from 'node:crypto';
import { MEASUREMENT_RE, MONEY_RE } from '@tatva/ai';
import {
  ROOM_PICTURE_KIND,
  ROOM_VISUAL_SIZE,
  RoomDrawingAsk,
  RoomPicturedDesign,
  RoomPictureToMake,
  type AiCapability,
  type AiFileRef,
  type AiRunErrorCode,
  type AiRunStatus,
  type ImageEditRequest,
} from '@tatva/contracts';
import sharp from 'sharp';
import { z } from 'zod';
import { storeAiOutput } from '../media/ai-output';
import { switchOn } from '../switch-on';
import { fitImageRequest } from './fit-request';
import { inGoodTime, storeReference, type RoomVisualContext } from './room-visual';
import { moderateStored } from './run';

/**
 * A picture of a planned bedroom, or of one design shown for it (`lab_room_picture`): one `plan_render` run. Tatva's private room
 * service draws the room furnished and says what to ask; the image model makes that drawing look
 * real, once. What it was told to say is never written down here. The picture is not measured
 * against the plan, so it is stored with the names of what is only for the look, and nothing more.
 */
export function isHomeRoomPicture(cap: AiCapability, params: Record<string, unknown>): boolean {
  return cap === 'plan_render' && params.kind === ROOM_PICTURE_KIND;
}

const ENGINE_MS = 60_000;
const Source = RoomDrawingAsk.extend({ design: RoomPicturedDesign.optional() }).strict();
/** What is read of a drawn design. Anything else the service says with it is left behind. */
const P = RoomPictureToMake.shape.picture.unwrap().shape;
const Drawn = z.object({
  designs: z.array(z.object({ title: z.string() })),
  picture: z.object(P).nullable(),
});

async function toMake(
  engine: { url: string; key: string } | undefined,
  { design, ...room }: z.infer<typeof Source>,
): Promise<RoomPictureToMake['picture'] | 'away'> {
  if (!engine) return 'away';
  // A design is asked for again exactly as it was for the page, and drawn large this time.
  const { title, round, furnish, pick, ...asked } = design ?? {};
  const body = design
    ? {
        ...room,
        ...asked,
        seed: `round-${round}`,
        draw: pick,
        ...(furnish && { furnish: { shell: true, at: new Date().toISOString() } }),
      }
    : room;
  try {
    const res = await fetch(`${engine.url}/v1/${design ? 'design' : 'picture'}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${engine.key}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ENGINE_MS),
    });
    if (!res.ok) return 'away';
    if (!design) return RoomPictureToMake.parse(await res.json()).picture;
    const drawn = Drawn.parse(await res.json());
    // The service has changed since the person chose: another design is never made in its place.
    return drawn.designs[design.pick]?.title === title ? drawn.picture : null;
  } catch {
    return 'away';
  }
}

export async function runHomeRoomPicture(
  ctx: RoomVisualContext,
): Promise<{ status: AiRunStatus; error_code?: AiRunErrorCode }> {
  const { deps, runId, route } = ctx;
  const { sql, storage } = deps;
  const aboveKey = `ai-port/${runId}/above.png`;
  const failed = (error_code: AiRunErrorCode, status: AiRunStatus = 'failed') =>
    ctx.finish({ status, error_code });
  const stopped = async () => {
    if (!(await switchOn(sql, 'lab_room_picture'))) return true;
    const [c] = await sql<{ cancel_requested_at: unknown }[]>`
      SELECT cancel_requested_at FROM ai_runs WHERE id = ${runId}`;
    return Boolean(c?.cancel_requested_at);
  };

  let req: ImageEditRequest | undefined;
  try {
    const room = Source.safeParse(ctx.params.source).data;
    if (!room) return await failed('INPUT_UNAVAILABLE');
    let at = Date.now();
    const p = await toMake(deps.roomEngine, room);
    await ctx.event('room_drawn', at, p === 'away' ? 'away' : p ? 'ok' : 'no_view');
    if (p === 'away') return await failed('PROVIDER_UNAVAILABLE');
    if (!p) return await failed('INPUT_UNAVAILABLE');
    // A size or a price is never sent to an image model.
    if (MEASUREMENT_RE.test(p.instruction) || MONEY_RE.test(p.instruction))
      return await failed('POLICY_BLOCKED', 'blocked_policy');

    const drawing = Buffer.from(p.drawing, 'base64');
    const above = Buffer.from(p.above, 'base64');
    const [d, a] = await Promise.all([sharp(drawing).metadata(), sharp(above).metadata()]);
    const { width_px: width, height_px: height } = ROOM_VISUAL_SIZE;
    if (d.width !== width || d.height !== height || !a.width || !a.height)
      return await failed('INPUT_UNAVAILABLE');
    const referenceId = await storeReference(ctx, drawing);
    await storage.write(aboveKey, above, 'image/png');
    const aboveId = randomUUID();
    const ref = async (
      file_id: string,
      key: string,
      body: Buffer,
      size: { width: number; height: number },
    ): Promise<AiFileRef> => ({
      file_id,
      url: (await storage.signedRead(key, 'image/png')).url,
      mime: 'image/png',
      ...size,
      sha256: createHash('sha256').update(body).digest('hex'),
    });

    // Switched off or cancelled while it was drawn: nothing is sent or paid for.
    if (await stopped()) return await failed('CANCELLED', 'cancelled');
    await ctx.progress({ stage: 'generating' });
    let detail: Record<string, unknown> | undefined;
    const { result, provider } = await ctx.attempt(
      'home_room_picture',
      async (by) => {
        const fitted = fitImageRequest(
          {
            capability: 'plan_render',
            model_id:
              by === route.fallback ? (route.fallbackModelId ?? route.modelId) : route.modelId,
            prompt_version: ctx.promptVersion,
            instruction: p.instruction,
            images: [
              {
                ...(await ref(referenceId, `files/${referenceId}/original.png`, drawing, {
                  width,
                  height,
                })),
                role: 'base',
              },
              {
                ...(await ref(aboveId, aboveKey, above, { width: a.width, height: a.height })),
                role: 'reference_layout',
              },
            ],
            concepts: 1,
            output: { aspect: '3:2' },
            ...(ctx.test ? { test: ctx.test } : {}),
          },
          by.features,
        );
        req = fitted.req;
        detail = { model: req.model_id, notes: fitted.notes };
        return inGoodTime(by.editImage(req));
      },
      () => detail,
    );
    const paid = {
      provider: provider.name,
      model: result.model_id,
      region: route.region,
      tokensIn: result.usage.tokens_in,
      cost: req ? provider.estimate('editImage', req).paise : 0,
      output: { notes: result.notes, seed_used: [result.seed_used] },
    };
    const concept = result.concepts[0];
    if (!concept)
      return await ctx.finish({ status: 'failed', error_code: 'EMPTY_OUTPUT', ...paid });

    await ctx.progress({ stage: 'checking' });
    at = Date.now();
    try {
      const stored = await storeAiOutput(deps, {
        runId,
        ownerUserId: ctx.userId,
        variantIndex: 0,
        concept,
        sourceFileId: referenceId,
        provider: provider.name,
        model: result.model_id,
      });
      const checks = {
        room_picture: { note: p.note, added: p.added },
        reference_file_id: referenceId,
      };
      await sql`UPDATE ai_run_outputs SET checks = ${JSON.stringify(checks)}::jsonb
                 WHERE run_id = ${runId} AND variant_index = 0`;
      await moderateStored(deps, runId, stored, 'moderating:1', ctx.event);
      await ctx.event('store_picture', at, 'ok');
    } catch (err) {
      const f = ctx.mapError(err);
      return await ctx.finish({ status: f.status, error_code: f.code, ...paid });
    }
    return await ctx.finish({ status: 'done', imagesOut: 1, ...paid });
  } catch (err) {
    const f = ctx.mapError(err);
    // One that hangs may still be charged, so it is counted.
    const cost = req && f.code === 'TIMED_OUT' ? route.primary.estimate('editImage', req).paise : 0;
    return await ctx.finish({ status: f.status, error_code: f.code, cost });
  } finally {
    await storage.remove(aboveKey).catch(() => undefined);
  }
}
