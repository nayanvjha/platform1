import { createHash } from 'node:crypto';
import {
  SURFACE_STEPS_MAX,
  SurfaceStep,
  type AiFileRef,
  type AiProvider,
  type EditChecks,
  type ImageEditRequest,
  type PreservationChecks,
  type SurfaceColourCheck,
} from '@tatva/contracts';
import { compileEdit, editFragmentsFrom, editVersionFrom } from '@tatva/ai';
import sharp from 'sharp';
import { storeAiOutput } from '../media/ai-output';
import { CompositeError, aspectMatches, compositeEdit } from '../media/composite';
import { MaskError, bitsBounds, maskBits, toPortMask } from '../media/mask-raster';
import { fitImageRequest } from './fit-request';
import { tryPreservation } from './preservation-checks';
import { moderateStored, RunFailure } from './run';
import { checkSurfaceColour, surfaceMaxDeltaE } from './surface-colour-check';
import {
  MAX_READ,
  loadBase,
  maskOfSelection,
  storeMask,
  type BaseImage,
  type EditRunContext,
} from './workspace-edit';

/**
 * AI-06: a "Surfaces and light" run. The one to three steps of `params.surface_steps` run one after
 * the other, each on the picture the step before it made, and end as one new version of the base.
 *
 * - All or nothing: a step that fails ends the run with nothing stored, so `finish` gives every use
 *   back. The base and the current picture are never touched.
 * - Nothing outside a surface's mask changes (`compositeEdit`, the same as every region edit).
 * - The new version is a preview: the project's current picture does not move until the member
 *   presses Apply (the existing restore route, free).
 * - A run the queue starts again after a crash reuses the pictures already paid for: each finished
 *   step is kept under `ai-runs/{runId}/` until the run ends, and is never asked for twice.
 * - A colour that came out far from the one chosen is reported, never asked for again by code.
 */

interface Picture {
  bytes: Buffer;
  key: string;
  mime: AiFileRef['mime'];
  width: number;
  height: number;
  sha256: string;
}

const stepKey = (runId: string, i: number) => `ai-runs/${runId}/surface-${i + 1}.png`;
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

export async function runSurfaceEdit(ctx: EditRunContext) {
  const { deps, runId, userId, params } = ctx;
  const { sql, storage } = deps;
  const editId = typeof params.edit_id === 'string' ? params.edit_id : '';
  const featherPx = Math.max(0, Number(params.feather_px ?? 8) || 0);
  const parsed = SurfaceStep.array().min(1).max(SURFACE_STEPS_MAX).safeParse(params.surface_steps);
  const temp: string[] = [];
  let used: AiProvider = ctx.route.primary;
  let tokensIn = 0;
  let cost = 0;

  const clean = async () => {
    for (const k of temp) await storage.remove(k).catch(() => undefined);
  };
  const end = async (
    status: 'failed' | 'blocked_policy' | 'cancelled' | 'unclear_photo',
    code: RunFailure['code'],
  ) => {
    await sql`
      UPDATE workspace_edits SET status = ${status === 'cancelled' ? 'cancelled' : 'failed'},
             failure_code = ${code}
       WHERE id = ${editId} AND status IN ('queued', 'running')`;
    await clean();
    return ctx.finish({
      status,
      error_code: code,
      output: { edit_id: editId },
      provider: used.name,
      model: ctx.modelFor(used),
      region: ctx.route.region,
      tokensIn,
      cost,
    });
  };

  try {
    const [edit] = await sql<{ base_version_id: string }[]>`
      UPDATE workspace_edits SET status = 'running'
       WHERE id = ${editId} AND user_id = ${userId} AND status IN ('queued', 'running')
       RETURNING base_version_id`;
    if (!edit || !parsed.success) return await end('failed', 'INPUT_UNAVAILABLE');
    const steps = parsed.data;

    await ctx.progress({ stage: 'preparing_mask' });
    let at = Date.now();
    const base = await loadBase(sql, userId, edit.base_version_id);
    const baseBytes = base ? await storage.read(base.key, MAX_READ).catch(() => null) : null;
    if (!base || !baseBytes) {
      await ctx.event('preparing_mask', at, 'INPUT_UNAVAILABLE');
      return await end('failed', 'INPUT_UNAVAILABLE');
    }
    // Every area is checked before the first provider call, so a bad one never costs anything.
    const masks: (Awaited<ReturnType<typeof maskOfSelection>> | null)[] = [];
    for (const [i, step] of steps.entries()) {
      try {
        const mask = step.selection ? await maskOfSelection(ctx, step.selection, base) : null;
        if (step.scope === 'local' && (!mask || mask.coverage === 0))
          throw new MaskError('mask_empty');
        masks.push(mask);
      } catch (err) {
        await ctx.event('preparing_mask', at, 'CHECK_FAILED', {
          detail: { step: i + 1, reason: err instanceof MaskError ? err.rule : 'mask_invalid' },
        });
        return await end('failed', 'CHECK_FAILED');
      }
    }
    // One surface: its mask is the edit's mask, as for a region edit (tidied with the edit).
    if (steps.length === 1 && masks[0]) {
      const m = masks[0];
      const maskFileId = await storeMask(ctx, m.png, m.width, m.height, base.fileId);
      await sql`UPDATE workspace_edits SET mask_file_id = ${maskFileId} WHERE id = ${editId}`;
    }
    await ctx.event('preparing_mask', at, 'ok', {
      detail: { steps: steps.length, coverage: masks.map((m) => m?.coverage ?? null) },
    });

    const maxDeltaE = await surfaceMaxDeltaE(sql);
    const colours: SurfaceColourCheck[] = [];
    let outsideMask: EditChecks['outside_mask'] = null;
    let preservation: PreservationChecks | null = null;
    let last: { model: string; region: string; seed: number | null; notes: string[] } | null = null;
    let picture: Picture = {
      bytes: baseBytes,
      key: base.key,
      mime: base.mime,
      width: base.width,
      height: base.height,
      sha256: base.sha256,
    };

    for (const [i, step] of steps.entries()) {
      const [c] = await sql<{ cancel_requested_at: unknown }[]>`
        SELECT cancel_requested_at FROM ai_runs WHERE id = ${runId}`;
      if (c?.cancel_requested_at) return await end('cancelled', 'CANCELLED');

      const mask = masks[i] ?? null;
      const key = stepKey(runId, i);
      temp.push(key);
      const before = picture;
      const kept = await storage.read(key, MAX_READ).catch(() => null);
      if (kept) {
        // Paid for before the restart: counted in the cost, not asked for again.
        cost += estimateOf(ctx, used, base);
        const m = await sharp(kept).metadata();
        picture = {
          bytes: kept,
          key,
          mime: 'image/png',
          width: m.width!,
          height: m.height!,
          sha256: sha(kept),
        };
        await ctx.event('calling_provider', Date.now(), 'reused', { detail: { step: i + 1 } });
      } else {
        await ctx.progress({ stage: 'calling_provider', step: i + 1, steps: steps.length });
        let portKey: string | null = null;
        if (mask) {
          portKey = `ai-runs/${runId}/port-mask-${i + 1}.png`;
          temp.push(portKey);
          await storage.write(
            portKey,
            await toPortMask(mask.png, before.width, before.height),
            'image/png',
          );
        }
        const made = await callStep(ctx, base, before, step, mask, portKey);
        used = made.provider;
        tokensIn += made.tokensIn;
        cost += estimateOf(ctx, used, base);
        last = made.last;

        await ctx.progress({ stage: 'compositing', step: i + 1, steps: steps.length });
        at = Date.now();
        try {
          if (mask) {
            const r = await compositeEdit({
              base: before.bytes,
              output: made.bytes,
              mask: mask.png,
              featherPx,
              displayWidth: base.displayWidth,
              adapterMaskMode: made.maskMode,
            });
            if (r.checks.final_changed_pixels !== 0) throw new CompositeError('outside_changed');
            outsideMask = r.checks;
            picture = {
              bytes: r.png,
              key,
              mime: 'image/png',
              width: r.width,
              height: r.height,
              sha256: sha(r.png),
            };
          } else {
            const m = await sharp(made.bytes).metadata();
            if (
              !m.width ||
              !m.height ||
              !aspectMatches(before.width, before.height, m.width, m.height)
            )
              throw new CompositeError('aspect_mismatch');
            const png = await sharp(made.bytes).png().toBuffer();
            picture = {
              bytes: png,
              key,
              mime: 'image/png',
              width: m.width,
              height: m.height,
              sha256: sha(png),
            };
          }
        } catch (err) {
          await ctx.event('compositing', at, 'CHECK_FAILED', {
            detail: {
              step: i + 1,
              reason: err instanceof CompositeError ? err.reason : 'composite_failed',
            },
          });
          return await end('failed', 'CHECK_FAILED');
        }
        await storage.write(key, picture.bytes, 'image/png');
        await ctx.event('compositing', at, 'ok', { detail: { step: i + 1, scope: step.scope } });
      }

      await ctx.progress({ stage: 'checking', step: i + 1, steps: steps.length });
      at = Date.now();
      if (step.surface && step.colour_hex && mask) {
        const check = await checkSurfaceColour({
          surface: step.surface,
          chosenHex: step.colour_hex,
          picture: picture.bytes,
          mask,
          maxDeltaE,
          featherPx,
        });
        if (check) colours.push(check);
        await ctx.event('checking', at, 'ok', {
          detail: { step: i + 1, delta_e: check?.delta_e ?? null, close: check?.close ?? null },
        });
      }
      if (step.kind === 'lighting') {
        // Report only, like every whole picture edit (AHS-P06.7): did the room keep its shape?
        preservation = await tryPreservation(
          deps,
          {
            base: before.bytes,
            provider: picture.bytes,
            final: null,
            mask: null,
            compared_with: 'base_master',
          },
          runId,
        );
      }
    }

    await ctx.progress({ stage: 'saving' });
    at = Date.now();
    const model = last?.model ?? ctx.modelFor(used);
    const stored = await storeAiOutput(deps, {
      runId,
      ownerUserId: userId,
      variantIndex: 0,
      concept: {
        bytes: picture.bytes,
        mime: 'image/png',
        width: picture.width,
        height: picture.height,
      },
      sourceFileId: base.fileId,
      provider: used.name,
      model,
      losslessOnly: true,
    });
    await moderateStored(deps, runId, stored, 'moderating', ctx.event);
    const whole = steps.some((s) => s.scope === 'whole');
    const checks: EditChecks = {
      scope: whole ? 'whole' : 'local',
      // One number only when it describes the whole edit; several steps are in the run's events.
      outside_mask: steps.length === 1 ? outsideMask : null,
      current_moved: false,
    };
    const versionId = await sql.begin(async (tx) => {
      await tx`SELECT 1 FROM design_projects WHERE id = ${base.projectId} FOR UPDATE`;
      const [row] = await tx<{ id: string }[]>`
        INSERT INTO redesign_versions
          (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai, run_id,
           source_version_id, edit_id)
        SELECT ${base.projectId}, ${userId}, COALESCE(max(number), 0) + 1, 'ai_edit', ${stored.fileId},
               ${base.originalFileId}, true, ${runId}, ${base.versionId}, ${editId}
          FROM redesign_versions WHERE project_id = ${base.projectId}
        RETURNING id`;
      // `surface_colour` and `preservation` are staff only; members read `editSurfaces`.
      await tx`
        UPDATE ai_run_outputs
           SET checks = ${JSON.stringify({
             ...checks,
             ...(colours.length ? { surface_colour: colours } : {}),
             ...(preservation ? { preservation } : {}),
           })}::jsonb, kept = true, kept_at = now(), seed_used = ${last?.seed ?? null}
         WHERE id = ${stored.outputId}`;
      await tx`
        UPDATE workspace_edits SET status = 'done', result_version_id = ${row!.id}, failure_code = NULL
         WHERE id = ${editId}`;
      return row!.id;
    });
    await ctx.event('saving', at, 'ok', { detail: { version_id: versionId } });
    await clean();
    return await ctx.finish({
      status: 'done',
      output: {
        edit_id: editId,
        version_id: versionId,
        checks,
        notes: last?.notes ?? [],
        provenance: {
          provider: used.name,
          model_id: model,
          prompt_version: ctx.promptVersion,
          compiler_version: editVersionFrom(ctx.prompt?.schema),
          base_version_id: base.versionId,
          edit_id: editId,
          steps: steps.length,
        },
      },
      provider: used.name,
      model,
      region: last?.region ?? ctx.route.region,
      tokensIn,
      cost,
      imagesOut: steps.length,
    } as Parameters<EditRunContext['finish']>[0]);
  } catch (err) {
    const f = ctx.mapError(err);
    return end(f.status as Parameters<typeof end>[0], f.code);
  }
}

/** What one step costs on the adapter that made it (an estimate, as for every image run). */
function estimateOf(ctx: EditRunContext, p: AiProvider, base: BaseImage): number {
  return p.estimate('editImage', {
    capability: 'room_edit',
    model_id: ctx.modelFor(p),
    prompt_version: ctx.promptVersion,
    instruction: '',
    images: [
      {
        file_id: base.fileId,
        url: '',
        mime: base.mime,
        width: base.width,
        height: base.height,
        sha256: base.sha256,
        role: 'base',
      },
    ],
    concepts: 1,
  }).paise;
}

/** One provider call through the run's ladder, on the picture the step before made. */
async function callStep(
  ctx: EditRunContext,
  base: BaseImage,
  before: Picture,
  step: SurfaceStep,
  mask: Awaited<ReturnType<typeof maskOfSelection>> | null,
  portKey: string | null,
) {
  const { storage } = ctx.deps;
  const fragments = editFragmentsFrom(ctx.prompt?.schema);
  const version = editVersionFrom(ctx.prompt?.schema);
  const bounds = mask
    ? bitsBounds(await maskBits(mask.png, mask.width, mask.height), mask.width, mask.height)
    : null;
  const sign = async (key: string, mime: AiFileRef['mime']) => {
    try {
      return (await storage.signedRead(key, mime)).url;
    } catch {
      throw new RunFailure('INPUT_UNAVAILABLE');
    }
  };
  let maskMode: 'exact' | 'guidance' | 'none' = 'none';
  let detail: Record<string, unknown> | undefined;
  const { result, provider } = await ctx.attempt(
    'calling_provider',
    async (p) => {
      const mode = p.features.mask;
      const compiled = compileEdit(
        {
          kind: step.kind,
          scope: step.scope,
          instruction: step.instruction,
          maskMode: mode,
          label: step.label,
          bounds,
          referenceRole: null,
          version,
          keepList: [],
        },
        fragments,
      );
      const fitted = fitImageRequest(
        {
          capability: 'room_edit',
          model_id: ctx.modelFor(p),
          prompt_version: ctx.promptVersion,
          instruction: compiled.instruction,
          images: [
            {
              file_id: base.fileId,
              url: await sign(before.key, before.mime),
              mime: before.mime,
              width: before.width,
              height: before.height,
              sha256: before.sha256,
              role: 'base',
            },
          ],
          concepts: 1,
          ...(mask && portKey && mode !== 'none'
            ? {
                mask: {
                  file_id: base.fileId,
                  url: await sign(portKey, 'image/png'),
                  mime: 'image/png' as const,
                  width: before.width,
                  height: before.height,
                  sha256: sha(portKey),
                },
              }
            : {}),
          output: { aspect: 'auto', format: 'png' },
          ...(ctx.test ? { test: ctx.test } : {}),
        } satisfies ImageEditRequest,
        p.features,
      );
      detail = {
        model: fitted.req.model_id,
        surface: step.surface,
        kind: step.kind,
        adapter_mask_mode: mode,
        instruction_hash: compiled.instruction_hash,
        notes: fitted.notes,
      };
      const out = await p.editImage(fitted.req);
      maskMode = mode;
      return { ...out, notes: [...fitted.notes, ...out.notes] };
    },
    () => detail,
  );
  const concept = result.concepts[0];
  if (!concept) throw new RunFailure('EMPTY_OUTPUT');
  return {
    bytes: Buffer.from(concept.bytes),
    provider,
    maskMode,
    tokensIn: result.usage.tokens_in,
    last: {
      model: result.model_id,
      region: result.region,
      seed: result.seed_used,
      notes: [...new Set(result.notes)],
    },
  };
}
