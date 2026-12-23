import { Inject, Injectable } from '@nestjs/common';
import {
  SurfaceEditsRequest,
  surfaceSegment,
  surfaceSteps,
  surfaceUses,
  validateSelection,
  selectionParts,
  type MaskSelection,
  type SurfaceChange,
  type SurfaceEditsResponse,
  type SurfaceLabel,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { DB } from '../../infra/infra.module';
import { AiGatewayService } from '../ai/gateway.service';
import { pgArray } from '../ai/sql-values';
import { CatalogueService } from '../catalogue/catalogue.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { WorkspaceEditsService, invalid, type StoredSegment } from './workspace-edits.service';

/** Each surface in the words locks are read by. */
const SURFACE_PART: Record<SurfaceLabel, string> = {
  walls: 'wall',
  accent_wall: 'wall',
  floor: 'floor',
  ceiling: 'ceiling',
  cabinet_fronts: 'cabinet',
};

/**
 * AI-06 (`mvx_ai_surfaces`): `POST /workspace/projects/:id/surface-edits`. The choices of the
 * "Surfaces and light" panel become fixed steps (`surfaceSteps`, code only) of ONE `room_edit` run
 * that makes one picture. One run and not three, because three runs could leave the member with
 * one surface done, two failed and uses gone; here every change is made or no use is counted.
 *
 * Order of refusals: switches (404), body (400: nothing chosen, too many, `uses_not_confirmed`), the
 * same press again (its edit, no second run), the gateway's own refusals (503, 403), the base (404),
 * the finish (404), the areas (400 `surface_not_found`), a locked part (409), then the allowance for all the changes at
 * once (429) before any row or provider call.
 */
@Injectable()
export class WorkspaceSurfaceEditsService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly features: FeatureFlagsService,
    private readonly gateway: AiGatewayService,
    private readonly edits: WorkspaceEditsService,
    private readonly catalogue: CatalogueService,
  ) {}

  async start(
    actor: UserActor,
    projectId: string,
    rawBody: unknown,
  ): Promise<SurfaceEditsResponse & { replayed: boolean }> {
    await this.features.assertOn('mvx_ai_surfaces');
    await this.features.assertOn('ai_workspace_edits');
    const body = new ZodPipe(SurfaceEditsRequest).transform(rawBody ?? {});
    const uses = surfaceUses(body);
    const prior = await this.edits.priorEdit(actor, projectId, body.nonce);
    if (prior) return { ...prior, uses };

    await this.gateway.preflight(actor, 'room_edit');
    const base = await this.edits.version(projectId, body.base_version_id);
    const finishes = await this.finishNames(body.surfaces);
    const areas = await this.areas(actor.userId, base, body.surfaces);
    // AI-05 (FR-5): a surface the member locked stays, and no area may take in a locked part.
    if (await this.features.isOn('mvx_ai_object_edit'))
      await this.edits.assertUnlocked(
        actor.userId,
        projectId,
        base.id,
        body.surfaces.map((s) => ({
          surface: SURFACE_PART[s.label],
          selection: areas.get(s.label)!.selection,
        })),
        base.width && base.height ? base.width / base.height : 4 / 3,
      );
    if (body.light) await this.edits.assertLightOpen(actor.userId, projectId, base.id);
    const steps = surfaceSteps(
      body,
      (s) => areas.get(s.label)!,
      (id) => finishes.get(id) ?? null,
    );

    await this.gateway.assertWithinLimits(actor.userId, 'room_edit', new Date(), uses);
    const parts = steps.flatMap((s) => (s.selection ? selectionParts(s.selection) : []));
    const edit = await this.edits.queueEdit(actor, projectId, {
      base,
      nonce: body.nonce,
      kind: steps[0]!.kind,
      scope: steps.some((s) => s.scope === 'whole') ? 'whole' : 'local',
      instruction: steps.map((s) => s.words).join('. '),
      // For the record of what was marked; the worker reads each step's own area.
      ...(parts.length === 1 ? { selection: parts[0]! } : {}),
      params: {
        surface_steps: steps,
        // The gateway prices one picture for each change and holds the sum.
        concepts: uses,
        feather_px: await this.edits.feather(),
      },
    });
    return { ...edit, uses };
  }

  /** The catalogue names of the chosen finishes; one that is not listed for its surface is a 404. */
  private async finishNames(surfaces: readonly SurfaceChange[]): Promise<Map<string, string>> {
    const asked = surfaces.filter((s) => s.finish !== undefined);
    if (!asked.length) return new Map();
    await this.catalogue.assertOn();
    const rows = await this.db.sql<{ slug: string; label: string; surfaces: string[] | string }[]>`
      SELECT slug, label, surfaces::text AS surfaces FROM catalogue_finishes
       WHERE slug = ANY (${pgArray(asked.map((s) => s.finish!))}::text[])`;
    const names = new Map<string, string>();
    for (const s of asked) {
      const row = rows.find((r) => r.slug === s.finish);
      const on = String(row?.surfaces ?? '');
      if (!row || !on.includes(s.label === 'floor' ? 'floor' : 'wall'))
        throw new ApiError('NOT_FOUND');
      names.set(row.slug, row.label);
    }
    return names;
  }

  /**
   * Where each surface is: the area the member marked, else the surface found by tap to select on
   * this very picture. Neither is `surface_not_found` with the surface's name, and nothing runs.
   */
  private async areas(
    userId: string,
    base: { id: string; width: number; height: number },
    surfaces: readonly SurfaceChange[],
  ): Promise<Map<string, { selection: MaskSelection; label: string | null }>> {
    const out = new Map<string, { selection: MaskSelection; label: string | null }>();
    const needsFound = surfaces.some((s) => !s.selection);
    const found = needsFound ? await this.found(userId, base.id) : null;
    const aspect = base.width && base.height ? base.width / base.height : 4 / 3;
    for (const s of surfaces) {
      if (s.selection) {
        // A hand-marked area is vectors only: a found surface is named by the server, never here.
        if (selectionParts(s.selection).some((p) => p.kind === 'segment'))
          throw invalid('surface_area', { surface: s.label });
        const issues = validateSelection(s.selection, {
          aspect,
          lookup: { bounds: () => null, hit: () => false },
        });
        if (issues.length) throw invalid('mask_empty', { surface: s.label });
        out.set(s.label, { selection: s.selection, label: null });
        continue;
      }
      const seg = found ? surfaceSegment(s.label, found.segments) : null;
      if (!found || !seg) throw invalid('surface_not_found', { surface: s.label });
      out.set(s.label, {
        selection: { kind: 'segment', segment_run_id: found.runId, label: seg.label },
        label: seg.label,
      });
    }
    return out;
  }

  private async found(
    userId: string,
    versionId: string,
  ): Promise<{ runId: string; segments: StoredSegment[] } | null> {
    const [r] = await this.db.sql<{ id: string; output: unknown }[]>`
      SELECT id, output FROM ai_runs
       WHERE user_id = ${userId} AND capability = 'room_segment' AND status = 'done'
         AND deleted_at IS NULL AND params->>'version_id' = ${versionId}
       ORDER BY created_at DESC LIMIT 1`;
    return r ? { runId: r.id, segments: this.edits.parseSegments(r.output) } : null;
  }
}
