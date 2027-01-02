import { createHash, randomUUID } from 'node:crypto';
import { MEASUREMENT_RE, MONEY_RE, answeredCallPaise, type ResolvedRoute } from '@tatva/ai';
import {
  AiCapabilitiesSetting,
  ROOM_IDEAS_VERSION,
  ROOM_IDEA_WRITTEN,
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
  type ImageResult,
  type StructuredRequest,
} from '@tatva/contracts';
import sharp from 'sharp';
import { z } from 'zod';
import { storeAiOutput } from '../media/ai-output';
import { rgbOf } from '../media/composite';
import { switchOn } from '../switch-on';
import { fitImageRequest } from './fit-request';
import { inGoodTime, storeReference, type RoomVisualContext } from './room-visual';
import { moderateStored } from './run';
import { aiSettings, readSetting } from './settings';

/**
 * A picture of a planned bedroom, or of one design shown for it (`lab_room_picture`): one `plan_render` run. Tatva's private room
 * service draws the room furnished and says what to ask; the image model makes that drawing look
 * real, once. What it was told to say is never written down here. The picture is not measured
 * against the plan, so it is stored with the names of what is only for the look, and nothing more.
 * A picture of an idea that Tatva AI wrote (`design.ideas`) leaves the image model freer, so a second
 * model holds it against the drawing first: one that changed the room is made once more, and after
 * that not shown.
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

/** The same for an idea, with what to ask the model that looks at the picture. */
const DrawnIdea = z.object({
  ideas: z.array(z.object({ id: z.string(), name: z.string() })),
  picture: z
    .object({ ...P, viewer: z.object({ system: z.string().min(1), text: z.string().max(8_000) }) })
    .nullable(),
});
const Judged = z.object({
  do: z.enum(['show', 'again', 'drawing']),
  mend: z.array(z.string().max(200)).max(4),
});
type ToMake = NonNullable<RoomPictureToMake['picture']> & {
  viewer?: { system: string; text: string };
};
type Engine = { url: string; key: string } | undefined;
type SourceOf = z.infer<typeof Source>;

async function tell(engine: NonNullable<Engine>, what: string, body: object): Promise<unknown> {
  const res = await fetch(`${engine.url}/v1/${what}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${engine.key}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(ENGINE_MS),
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

/** What the room service is asked for a drawn idea: the same ideas again, and the one that was chosen. */
const ideaAsk = ({ design, ...room }: SourceOf, answer: string) => ({
  ...room,
  words: design!.words,
  budget_paise: design!.budget_paise,
  price_paise: design!.price_paise,
  seed: 'ideas',
  draw: design!.pick,
  picture: 'idea' as const,
  idea_answer: answer,
});

async function toMake(
  engine: Engine,
  source: SourceOf,
  idea: { answer: string; mend: string[] } | null,
): Promise<ToMake | null | 'away'> {
  if (!engine) return 'away';
  const { design, ...room } = source;
  try {
    if (!design) return RoomPictureToMake.parse(await tell(engine, 'picture', room)).picture;
    const { title, round, furnish, pick } = design;
    if (idea) {
      const body = { ...ideaAsk(source, idea.answer), mend: idea.mend };
      const drawn = DrawnIdea.parse(await tell(engine, 'design', body));
      const it = drawn.ideas[pick];
      return it?.name === title && it.id.startsWith(ROOM_IDEA_WRITTEN) ? drawn.picture : null;
    }
    // A design is asked for again exactly as it was for the page, and drawn large this time.
    const drawn = Drawn.parse(
      await tell(engine, 'design', {
        ...room,
        words: design.words,
        budget_paise: design.budget_paise,
        price_paise: design.price_paise,
        seed: `round-${round}`,
        draw: pick,
        ...(furnish && { furnish: { shell: true, at: new Date().toISOString() } }),
      }),
    );
    // The service has changed since the person chose: another design is never made in its place.
    return drawn.designs[pick]?.title === title ? drawn.picture : null;
  } catch {
    return 'away';
  }
}

/** What Tatva AI wrote for this person, as the run that wrote it keeps it. */
async function writtenFor(ctx: RoomVisualContext, id: string): Promise<string | null> {
  const [row] = await ctx.deps.sql<{ answer: string | null }[]>`
    SELECT output->>'idea_answer' AS answer FROM ai_runs
     WHERE id = ${id} AND user_id = ${ctx.userId} AND status = 'done' AND deleted_at IS NULL
       AND capability = 'room_talk' AND prompt_version = ${ROOM_IDEAS_VERSION}`;
  return row?.answer ?? null;
}

/** Who looks at a picture of an idea, or null: then none is paid for. */
async function lookerOf({ deps }: RoomVisualContext): Promise<ResolvedRoute | null> {
  try {
    const caps = await readSetting(deps.sql, 'ai.capabilities', AiCapabilitiesSetting);
    if (caps?.room_check !== true) return null;
    const [routes, providers] = await Promise.all([
      aiSettings.routes(deps.sql),
      aiSettings.providers(deps.sql),
    ]);
    return deps.registry.resolve('room_check', routes, providers);
  } catch {
    return null;
  }
}

/** The model's answer is read by the room service, so here it only has to be an object. */
const LOOK = {
  type: 'object',
  properties: {
    parts: { type: 'object' },
    faults: { type: 'array', items: { type: 'string' } },
  },
  required: ['parts', 'faults'],
};
const JUDGED_SIZE = { width: 240, height: 160 };

/** Holds a picture against the drawing of the room. Unseen, unread or unsure is never `show`. */
async function look(
  ctx: RoomVisualContext,
  o: {
    by: ResolvedRoute;
    viewer: { system: string; text: string };
    drawing: () => Promise<AiFileRef>;
    bytes: Buffer;
    ask: ReturnType<typeof ideaAsk>;
    tries: number;
    spent: (paise: number) => void;
  },
): Promise<z.infer<typeof Judged>> {
  const { storage, roomEngine } = ctx.deps;
  const at = Date.now();
  const key = `ai-port/${ctx.runId}/look-${o.tries}.jpg`;
  try {
    // A smaller copy is enough to look at, and costs less to read.
    const small = await sharp(o.bytes)
      .resize({ width: 1024, withoutEnlargement: true })
      .jpeg({ quality: 88 })
      .toBuffer({ resolveWithObject: true });
    await storage.write(key, small.data, 'image/jpeg');
    const req: StructuredRequest = {
      capability: 'room_check',
      model_id: o.by.modelId,
      prompt_version: 'room-kept',
      system: o.viewer.system,
      user_text: o.viewer.text,
      images: [],
      schema: LOOK,
      max_output_tokens: 1_500,
    };
    const { result, provider } = await ctx.attempt(
      'room_look',
      async (p) =>
        p.analyseImage({
          ...req,
          model_id: p === o.by.fallback ? (o.by.fallbackModelId ?? o.by.modelId) : o.by.modelId,
          images: [
            await o.drawing(),
            {
              file_id: randomUUID(),
              url: (await storage.signedRead(key, 'image/jpeg')).url,
              mime: 'image/jpeg',
              width: small.info.width,
              height: small.info.height,
              sha256: createHash('sha256').update(small.data).digest('hex'),
            },
          ],
        }),
      undefined,
      o.by,
    );
    o.spent(answeredCallPaise(provider, 'analyseImage', req, result));
    const tiny = await rgbOf(o.bytes, JUDGED_SIZE);
    const judged = Judged.parse(
      await tell(roomEngine!, 'judge', {
        design: o.ask,
        rgb_base64: tiny.data.toString('base64'),
        shape: null,
        viewer: JSON.stringify(result.output).slice(0, 8_000),
        tries: o.tries,
      }),
    );
    await ctx.event('room_checked', at, judged.do);
    return judged;
  } catch {
    await ctx.event('room_checked', at, 'unseen');
    return { do: 'drawing', mend: [] };
  } finally {
    await storage.remove(key).catch(() => undefined);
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
  /** Of the pictures and looks that came back; the one that hangs is added where that is seen. */
  let spent = 0;
  let pictures = 0;
  try {
    const room = Source.safeParse(ctx.params.source).data;
    if (!room) return await failed('INPUT_UNAVAILABLE');
    let at = Date.now();
    const answer = room.design?.ideas ? await writtenFor(ctx, room.design.ideas) : null;
    if (room.design?.ideas && !answer) return await failed('INPUT_UNAVAILABLE');
    const looker = answer ? await lookerOf(ctx) : null;
    if (answer && !looker) return await failed('PROVIDER_UNAVAILABLE');
    let p = await toMake(deps.roomEngine, room, answer ? { answer, mend: [] } : null);
    await ctx.event('room_drawn', at, p === 'away' ? 'away' : p ? 'ok' : 'no_view');
    if (p === 'away') return await failed('PROVIDER_UNAVAILABLE');
    if (!p) return await failed('INPUT_UNAVAILABLE');
    // A size or a price is never sent to an image model.
    const unsaid = (words: string) => MEASUREMENT_RE.test(words) || MONEY_RE.test(words);
    if (unsaid(p.instruction)) return await failed('POLICY_BLOCKED', 'blocked_policy');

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

    const base = async () => ({
      ...(await ref(referenceId, `files/${referenceId}/original.png`, drawing, { width, height })),
      role: 'base' as const,
    });
    let detail: Record<string, unknown> | undefined;
    const paint = (instruction: string) =>
      ctx.attempt<ImageResult>(
        'home_room_picture',
        async (by) => {
          const fitted = fitImageRequest(
            {
              capability: 'plan_render',
              model_id:
                by === route.fallback ? (route.fallbackModelId ?? route.modelId) : route.modelId,
              prompt_version: ctx.promptVersion,
              instruction,
              images: [
                await base(),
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

    // Switched off or cancelled while it was drawn: nothing is sent or paid for.
    if (await stopped()) return await failed('CANCELLED', 'cancelled');
    await ctx.progress({ stage: 'generating' });
    let { result, provider } = await paint(p.instruction);
    const paid = () => ({
      provider: provider.name,
      model: result.model_id,
      region: route.region,
      tokensIn: result.usage.tokens_in,
      cost: spent,
      imagesOut: pictures,
      output: { notes: result.notes, seed_used: [result.seed_used] },
    });
    const count = () => {
      spent += req ? provider.estimate('editImage', req).paise : 0;
      req = undefined;
      if (result.concepts[0]) pictures += 1;
    };
    count();
    if (!result.concepts[0])
      return await ctx.finish({ status: 'failed', error_code: 'EMPTY_OUTPUT', ...paid() });

    if (answer && looker)
      for (let tries = 1; ; tries++) {
        const judged = await look(ctx, {
          by: looker,
          viewer: p.viewer!,
          drawing: base,
          bytes: Buffer.from(result.concepts[0].bytes),
          ask: ideaAsk(room, answer),
          tries,
          spent: (paise) => (spent += paise),
        });
        if (judged.do === 'show') break;
        const notShown = () =>
          ctx.finish({ status: 'failed', error_code: 'CHECK_FAILED', ...paid() });
        if (judged.do !== 'again' || tries > 1 || (await stopped())) return await notShown();
        const again = await toMake(deps.roomEngine, room, { answer, mend: judged.mend });
        if (!again || again === 'away' || unsaid(again.instruction)) return await notShown();
        p = again;
        ({ result, provider } = await paint(p.instruction));
        count();
        if (!result.concepts[0]) return await notShown();
      }
    const concept = result.concepts[0];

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
      return await ctx.finish({ status: f.status, error_code: f.code, ...paid() });
    }
    return await ctx.finish({ status: 'done', ...paid() });
  } catch (err) {
    const f = ctx.mapError(err);
    // One that hangs may still be charged, so it is counted.
    const cost = req && f.code === 'TIMED_OUT' ? route.primary.estimate('editImage', req).paise : 0;
    return await ctx.finish({
      status: f.status,
      error_code: f.code,
      cost: spent + cost,
      imagesOut: pictures + (cost ? 1 : 0),
    });
  } finally {
    await storage.remove(aboveKey).catch(() => undefined);
  }
}
