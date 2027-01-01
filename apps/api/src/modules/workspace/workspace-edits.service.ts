import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { cleanKeepList, isSacredLabel } from '@tatva/ai';
import {
  AiRunStatus,
  type ElementLock,
  EDIT_CHAIN_MAX,
  EDIT_CHAIN_REASON,
  EDIT_LOCKED_LIGHT_REASON,
  EDIT_LOCKED_REASON,
  EDIT_LOCKED_WHOLE_REASON,
  lockFor,
  locksLight,
  AiStage,
  EditChecks,
  withoutQuality,
  EditRegionRequest,
  MaskSelection,
  RoomReadingV3,
  SURFACE_SEGMENT_LABELS,
  CLIENT_FEATURE,
  editSurfaces,
  SegmentHitGrid,
  StartSegmentsRequest,
  WorkspaceSegment,
  coverageEstimate,
  editStage,
  gridCovered,
  hitTest,
  selectionParts,
  validateSelection,
  type EditKind,
  type EditScope,
  type HitGrid,
  type MaskBounds,
  type WorkspaceEdit,
  type WorkspaceProject,
  type WorkspaceSegments,
  type WorkspaceUses,
} from '@tatva/contracts';
import { outsideMark } from './outside-mark';
import { type DbHandle } from '@tatva/db';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { clientHasFeature } from '../../common/request-context';
import { DB } from '../../infra/infra.module';
import { AiGatewayService } from '../ai/gateway.service';
import { assertAiOutputNotHeld } from '../ai/output-review';
import { iso } from '../ai/sql-values';
import { assertLibraryRights } from '../files/ai-use';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { collagePlacement, collageSelection } from './edit-references';
import { storedLocks } from './element-locks';
import { photoToolsEditOptions } from './edit-photo-tools';

/** A mask at or above this share of the picture is the whole picture (prompt 09 H.4). */
export const FULL_FRAME_COVERAGE = 0.98;
/** AI-03 (FR-4): the refusal's rule, and the share of a religious item a mask may brush past. */
export const SACRED_RULE = 'sacred_object';
const SACRED_COVER = 0.1;
/** How long a done segment run for the same version and labels is reused. */
const SEGMENT_CACHE_DAYS = 30;
const EDITS_IN_PAYLOAD = 20;

function json<T>(v: unknown): T | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') {
    try {
      return JSON.parse(v) as T;
    } catch {
      return null;
    }
  }
  return v as T;
}

/** AI-06: `surfaces` of a "Surfaces and light" edit; nothing for every other edit. */
function surfacePart(params: unknown, checks: unknown) {
  const surfaces = editSurfaces(json(params), json(checks));
  return surfaces ? { surfaces } : {};
}

export const invalid = (rule: string, extra: Record<string, unknown> = {}) =>
  new ApiError('VALIDATION_FAILED', { issues: [{ path: '$.selection', rule, ...extra }] });

export interface StoredSegment {
  label: string;
  file_id: string;
  score: number;
  bounds: MaskBounds;
  hit_grid: HitGrid;
}

/** The labels tap-to-select asks for: the architecture, then the reading's furniture (deduplicated). */
export function segmentLabels(reading: unknown): string[] {
  const out = ['wall', 'floor', 'ceiling'];
  const v3 = RoomReadingV3.safeParse(reading);
  if (!v3.success) return [...out, 'window', 'door'];
  if (v3.data.windows.length) out.push('window');
  if (v3.data.doors.length) out.push('door');
  for (const f of v3.data.furniture) out.push(f.category.replace(/-/g, ' '));
  return [...new Set(out)].slice(0, 32);
}

/**
 * ARD 09: region edits (`POST /workspace/projects/:id/edits`) and tap-to-select segments
 * (`POST .../segments`), and their part of the project payload. Order of refusals for an edit:
 * flag (404), body (400), the gateway's refusals for `room_edit` (503, 403), the base version
 * (404), the reference (404), the selection or mask (400 `selection_required`, `mask_empty`,
 * `mask_too_large_for_local`, `mask_size_mismatch`), the quota (429), then the edit row and the run;
 * a refused run marks the edit `refused` with the code and leaves the base untouched.
 */
@Injectable()
export class WorkspaceEditsService {
  private readonly logger = new Logger(WorkspaceEditsService.name);

  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly features: FeatureFlagsService,
    private readonly settings: SettingsService,
    private readonly gateway: AiGatewayService,
  ) {}

  /** 409 when this version's picture was held: it may not be read, or sent to a provider, again. */
  async assertNotHeld(versionId: string): Promise<void> {
    const [f] = await this.db.sql<{ purpose: string; moderation: string }[]>`
      SELECT f.purpose::text AS purpose, f.moderation_status::text AS moderation
        FROM redesign_versions v JOIN files f ON f.id = v.file_id WHERE v.id = ${versionId}`;
    assertAiOutputNotHeld(f?.purpose, f?.moderation);
  }

  async version(projectId: string, versionId: string) {
    const [v] = await this.db.sql<
      {
        id: string;
        file_id: string;
        width: number | null;
        height: number | null;
        variants_meta: unknown;
        purpose: string;
        moderation: string;
      }[]
    >`
      SELECT v.id, v.file_id, f.width, f.height, f.variants_meta, f.purpose::text AS purpose,
             f.moderation_status::text AS moderation
        FROM redesign_versions v JOIN files f ON f.id = v.file_id AND f.deleted_at IS NULL
       WHERE v.id = ${versionId} AND v.project_id = ${projectId} AND v.deleted_at IS NULL`;
    if (!v) throw new ApiError('NOT_FOUND');
    // Every edit, surface change and segmentation starts here, before anything is spent.
    assertAiOutputNotHeld(v.purpose, v.moderation);
    const meta = json<Record<string, { w?: number; h?: number }>>(v.variants_meta) ?? {};
    const width = Number(meta.display?.w ?? v.width ?? 0);
    const height = Number(meta.display?.h ?? v.height ?? 0);
    return { id: v.id, fileId: v.file_id, width, height };
  }

  /** A done `room_segment` run of this member, with its stored segments (404 for anyone else's). */
  async segmentRun(userId: string, runId: string): Promise<StoredSegment[]> {
    const [r] = await this.db.sql<{ output: unknown }[]>`
      SELECT output FROM ai_runs
       WHERE id = ${runId} AND user_id = ${userId} AND capability = 'room_segment' AND status = 'done'
         AND deleted_at IS NULL`;
    if (!r) throw new ApiError('NOT_FOUND');
    return this.parseSegments(r.output);
  }

  parseSegments(output: unknown): StoredSegment[] {
    const segs = json<{ segments?: unknown[] }>(output)?.segments ?? [];
    return segs.flatMap((s) => {
      const p = WorkspaceSegment.safeParse(s);
      return p.success ? [p.data] : [];
    });
  }

  async feather(): Promise<number> {
    const w = await this.settings.getOptional(SETTING.aiWorkspace.key, SETTING.aiWorkspace.schema);
    return w?.edit_feather_px ?? 8;
  }

  async start(
    actor: UserActor,
    projectId: string,
    rawBody: unknown,
    /**
     * `keepList` (RR-5, chat only, server side): what the member asked to keep unchanged (compiler
     * e3). `editor` (AI-03 FR-4): the picture editor, which refuses a mask over a religious item;
     * the chat keeps its own rule (LIVE-02: only when the member's words name one).
     */
    opts: { keepList?: string[]; editor?: boolean } = {},
  ): Promise<{ edit_id: string; run_id: string; replayed: boolean }> {
    await this.features.assertOn('ai_workspace_edits');
    const body = new ZodPipe(EditRegionRequest).transform(rawBody ?? {});
    // AHS-P06.3: "Keep unchanged" and the soft edge count only while `ahs_photo_tools` is on.
    const photoTools =
      (body.keep !== undefined || body.soft_edge !== undefined) &&
      (await this.features.isOn('ahs_photo_tools'));
    const { keepList, featherPx } = photoToolsEditOptions(body, photoTools, {
      keepList: cleanKeepList(opts.keepList),
      featherPx: await this.feather(),
    });
    // A double press with the same nonce answers the same edit.
    const prior = await this.priorEdit(actor, projectId, body.nonce);
    if (prior) return prior;

    const objectEdit = opts.editor === true && (await this.features.isOn('mvx_ai_object_edit'));
    if (body.preview && !objectEdit) throw new ApiError('NOT_FOUND');

    await this.gateway.preflight(actor, 'room_edit');
    const base = await this.version(projectId, body.base_version_id);
    if (body.preview) await this.assertChainOpen(base.id);
    const aspect = base.width && base.height ? base.width / base.height : 4 / 3;

    let reference: { file_id: string; role: string } | null = null;
    if (body.reference_ids?.length) {
      const [ref] = await this.db.sql<
        { file_id: string; role: string; collection_item_id: string | null }[]
      >`
        SELECT file_id, role, collection_item_id FROM workspace_references
         WHERE id = ${body.reference_ids[0]!} AND project_id = ${projectId} AND user_id = ${actor.userId}
           AND deleted_at IS NULL AND analysis_status = 'ready'`;
      if (!ref) throw new ApiError('NOT_FOUND');
      await assertLibraryRights(this.db, [ref.collection_item_id]);
      reference = { file_id: ref.file_id, role: ref.role };
    }

    // AHS-P06.5: a collage placement (switch on, e8 active) is the edit's box mask.
    const placement = await collagePlacement(
      body,
      () => this.features.isOn('ahs_photo_tools'),
      () => this.gateway.promptVersion('room_edit'),
    );

    // ---- scope (prompt 09 H.4) ----------------------------------------------------------------
    let selection: MaskSelection | undefined = placement
      ? collageSelection(placement)
      : body.selection;
    let scope: EditScope = 'local';
    let label: string | null = null;
    let wholeFrame = false;
    if (body.mask_file_id) {
      const [m] = await this.db.sql<
        { width: number | null; height: number | null; mime: string }[]
      >`
        SELECT width, height, mime FROM files
         WHERE id = ${body.mask_file_id} AND owner_user_id = ${actor.userId} AND purpose = 'ai_mask'
           AND scan_status = 'clean' AND deleted_at IS NULL`;
      if (!m) throw new ApiError('NOT_FOUND');
      // Uploaded as PNG (files service); J-12 keeps a JPEG original, which the worker thresholds.
      if (Number(m.width) !== base.width || Number(m.height) !== base.height) {
        throw invalid('mask_size_mismatch', { width: base.width, height: base.height });
      }
    } else if (selection) {
      const segs = new Map<string, StoredSegment[]>();
      for (const p of selectionParts(selection)) {
        if (p.kind !== 'segment' || segs.has(p.segment_run_id)) continue;
        const found = await this.segmentRun(actor.userId, p.segment_run_id);
        if (p.label !== null && !found.some((s) => s.label === p.label))
          throw new ApiError('NOT_FOUND');
        segs.set(p.segment_run_id, found);
      }
      const find = (p: { segment_run_id: string; label: string | null }) =>
        (segs.get(p.segment_run_id) ?? []).find((s) => p.label === null || s.label === p.label);
      const lookup = {
        bounds: (p: { segment_run_id: string; label: string | null }) => find(p)?.bounds ?? null,
        hit: (p: { segment_run_id: string; label: string | null }, x: number, y: number) => {
          const s = find(p);
          return s ? hitTest(s.hit_grid, x, y) : false;
        },
      };
      const issues = validateSelection(selection, { aspect, lookup });
      if (issues.length)
        throw invalid(issues[0]!.rule === 'out_of_range' ? 'mask_empty' : issues[0]!.rule);
      const parts = selectionParts(selection);
      const seg = parts.length === 1 && parts[0]!.kind === 'segment' ? parts[0] : null;
      label = seg && seg.kind === 'segment' ? seg.label : null;
      if (coverageEstimate(selection, { aspect, lookup }) >= FULL_FRAME_COVERAGE) wholeFrame = true;
    } else if (body.kind === 'lighting') {
      scope = 'whole';
    } else {
      // The instruction names an object found in the current segment run: that object (local).
      const named = await this.namedSegment(actor.userId, base.id, body.instruction);
      if (!named) throw invalid('selection_required');
      selection = { kind: 'segment', segment_run_id: named.runId, label: named.label };
      label = named.label;
    }
    if (wholeFrame) {
      // Remove and Add need a place; a full-frame mask for them is refused, any other kind is whole.
      if (body.kind === 'remove' || body.kind === 'add') throw invalid('mask_too_large_for_local');
      scope = 'whole';
      selection = undefined;
    }

    // AI-03 (FR-4): never a mask over a religious item the picture's parts show.
    if (
      opts.editor &&
      selection &&
      scope === 'local' &&
      (await this.features.isOn('mvx_ai_looks')) &&
      (await this.coversSacred(actor.userId, base.id, selection, aspect))
    ) {
      throw invalid(SACRED_RULE);
    }

    if (body.kind === 'lighting') await this.assertLightOpen(actor.userId, projectId, base.id);
    // AI-05 (FR-5): never a mask over a part the member locked, nor the whole picture around it;
    // the light alone changes no part.
    if (objectEdit && selection && scope === 'local')
      await this.assertUnlocked(actor.userId, projectId, base.id, [{ selection }], aspect);
    if (
      objectEdit &&
      scope === 'whole' &&
      body.kind !== 'lighting' &&
      (await this.activeLocks(actor.userId, projectId, base.id)).length > 0
    )
      throw new ApiError('INVALID_STATE', { reason: EDIT_LOCKED_WHOLE_REASON });

    // Quota answers before any write (429 with reset_at).
    await this.gateway.assertWithinLimits(actor.userId, 'room_edit');
    return this.queueEdit(actor, projectId, {
      base,
      nonce: body.nonce,
      kind: body.kind,
      scope,
      instruction: body.instruction,
      selection,
      maskFileId: body.mask_file_id ?? null,
      reference,
      params: {
        ...(selection && scope === 'local' ? { selection } : {}),
        ...(body.mask_file_id ? { mask_file_id: body.mask_file_id } : {}),
        ...(label ? { label } : {}),
        ...(wholeFrame ? { whole_frame: true } : {}),
        ...(reference
          ? { reference_file_id: reference.file_id, reference_role: reference.role }
          : {}),
        ...(placement && scope === 'local' ? { placement } : {}),
        feather_px: featherPx,
        ...(keepList.length ? { keep_list: keepList } : {}),
        ...(body.preview ? { preview: true } : {}),
      },
    });
  }

  /**
   * Whether a selection takes in a religious item. Known only from the picture's found parts
   * (`room_segment`): a chosen part by its label, a drawn area by how much of the item it covers.
   * With no parts found the compiler's own rule still protects them.
   */
  private async coversSacred(
    userId: string,
    versionId: string,
    selection: MaskSelection,
    aspect: number,
  ): Promise<boolean> {
    return this.coversPart(userId, versionId, selection, aspect, isSacredLabel);
  }

  /** Whether a selection takes in a found part of a kind: by its label, or by how much it covers. */
  private async coversPart(
    userId: string,
    versionId: string,
    selection: MaskSelection,
    aspect: number,
    is: (label: string) => boolean,
  ): Promise<boolean> {
    const parts = selectionParts(selection);
    if (parts.some((p) => p.kind === 'segment' && p.label !== null && is(p.label))) return true;
    const latest = await this.nearestSegments(userId, versionId);
    const guarded = (latest?.segments ?? []).filter((s) => is(s.label));
    if (guarded.length === 0) return false;
    const runs = new Map<string, StoredSegment[]>();
    for (const p of parts) {
      if (p.kind === 'segment' && !runs.has(p.segment_run_id))
        runs.set(p.segment_run_id, await this.segmentRun(userId, p.segment_run_id));
    }
    const find = (p: { segment_run_id: string; label: string | null }) =>
      (runs.get(p.segment_run_id) ?? []).find((s) => p.label === null || s.label === p.label);
    const lookup = {
      bounds: (p: { segment_run_id: string; label: string | null }) => find(p)?.bounds ?? null,
      hit: (p: { segment_run_id: string; label: string | null }, x: number, y: number) => {
        const s = find(p);
        return s ? hitTest(s.hit_grid, x, y) : false;
      },
    };
    return guarded.some((s) => gridCovered(selection, s.hit_grid, aspect, lookup) >= SACRED_COVER);
  }

  /**
   * AI-05 (FR-5): 409 when a change takes in a part the member locked on this picture or on a
   * picture it was made from: by the name of the surface, or by the found parts under the area, as
   * for a religious item.
   */
  async assertUnlocked(
    userId: string,
    projectId: string,
    versionId: string,
    changes: readonly { selection: MaskSelection; surface?: string }[],
    aspect: number,
  ): Promise<void> {
    const locks = await this.activeLocks(userId, projectId, versionId);
    if (locks.length === 0) return;
    const locked = (label: string) => lockFor(label, locks) !== null;
    for (const c of changes)
      if (
        (c.surface && locked(c.surface)) ||
        (await this.coversPart(userId, versionId, c.selection, aspect, locked))
      )
        throw new ApiError('INVALID_STATE', { reason: EDIT_LOCKED_REASON });
  }

  /** AI-05 (FR-5): 409 for any change of light, from any screen or the chat, while it is locked. */
  async assertLightOpen(userId: string, projectId: string, versionId: string): Promise<void> {
    if (!(await this.features.isOn('mvx_ai_object_edit'))) return;
    if (locksLight(await this.activeLocks(userId, projectId, versionId)))
      throw new ApiError('INVALID_STATE', { reason: EDIT_LOCKED_LIGHT_REASON });
  }

  /** The member's locks that hold for this picture: made on it, or on one it was made from. */
  private async activeLocks(
    userId: string,
    projectId: string,
    versionId: string,
  ): Promise<ElementLock[]> {
    const [p] = await this.db.sql<{ workspace_settings: unknown }[]>`
      SELECT workspace_settings FROM design_projects
       WHERE id = ${projectId} AND owner_user_id = ${userId}`;
    const { locks, source_version_id: source } = storedLocks(json(p?.workspace_settings));
    if (!source || locks.length === 0) return [];
    return (await this.ancestors(versionId)).some((v) => v.id === source) ? locks : [];
  }

  /** AI-05 (FR-6): twenty edits in a row, then a new version is started (a branch starts again). */
  private async assertChainOpen(versionId: string): Promise<void> {
    let edits = 0;
    for (const v of await this.ancestors(versionId)) {
      if (v.kind !== 'ai_edit') break;
      edits += 1;
    }
    if (edits >= EDIT_CHAIN_MAX) throw new ApiError('INVALID_STATE', { reason: EDIT_CHAIN_REASON });
  }

  /** The version and what it was made from, newest first. */
  private ancestors(versionId: string): Promise<{ id: string; kind: string }[]> {
    return this.db.sql<{ id: string; kind: string }[]>`
      WITH RECURSIVE chain AS (
        SELECT id, kind::text AS kind, source_version_id, project_id, 1 AS depth
          FROM redesign_versions WHERE id = ${versionId}
        UNION ALL
        SELECT v.id, v.kind::text, v.source_version_id, v.project_id, c.depth + 1
          FROM redesign_versions v
          JOIN chain c ON v.id = c.source_version_id AND v.project_id = c.project_id
         WHERE c.depth < 200)
      SELECT id, kind FROM chain ORDER BY depth`;
  }

  /** The answer of an earlier press with the same nonce, or null. */
  async priorEdit(actor: UserActor, projectId: string, nonce: string) {
    const [prior] = await this.db.sql<{ edit_id: string; run_id: string }[]>`
      SELECT e.id AS edit_id, e.run_id FROM workspace_edits e JOIN ai_runs r ON r.id = e.run_id
       WHERE e.project_id = ${projectId} AND e.user_id = ${actor.userId} AND r.nonce = ${nonce}
         AND r.capability = 'room_edit'
       LIMIT 1`;
    return prior ? { ...prior, replayed: true } : null;
  }

  /**
   * The edit row and its one `room_edit` run (region edits and AI-06 surface edits). Every refusal
   * must have been answered before this; a run the gateway refuses marks the edit `refused`.
   */
  async queueEdit(
    actor: UserActor,
    projectId: string,
    e: {
      base: { id: string; fileId: string };
      nonce: string;
      kind: EditKind;
      scope: EditScope;
      instruction: string;
      selection?: MaskSelection;
      maskFileId?: string | null;
      reference?: { file_id: string; role: string } | null;
      params: Record<string, unknown>;
    },
  ): Promise<{ edit_id: string; run_id: string; replayed: boolean }> {
    const [edit] = await this.db.sql<{ id: string }[]>`
      INSERT INTO workspace_edits (project_id, user_id, base_version_id, mask_file_id, selection, kind, scope, instruction)
      VALUES (${projectId}, ${actor.userId}, ${e.base.id}, ${e.maskFileId ?? null},
              ${JSON.stringify(e.selection ?? {})}::jsonb, ${e.kind}, ${e.scope}, ${e.instruction})
      RETURNING id`;
    const editId = edit!.id;
    let runId: string;
    try {
      const started = await this.gateway.createRun(actor, {
        capability: 'room_edit',
        inputFileIds: [e.base.fileId],
        ...(e.reference
          ? { memberReferences: [e.reference], memberReferencesProjectId: projectId }
          : {}),
        params: {
          workspace_edit: true,
          edit_id: editId,
          project_id: projectId,
          base_version_id: e.base.id,
          kind: e.kind,
          scope: e.scope,
          instruction: e.instruction,
          ...e.params,
        },
        nonce: e.nonce,
        baseVersionId: e.base.id,
        priority: 'interactive',
      });
      runId = started.runId;
    } catch (err) {
      // RR-9: a double press with the same nonce that lost the race answers the first press's edit
      // (its run holds the edit id) and leaves no second edit row.
      if (err instanceof ApiError && err.code === 'AI_RUN_IN_PROGRESS') {
        const [first] = await this.db.sql<{ edit_id: string; run_id: string }[]>`
          SELECT params->>'edit_id' AS edit_id, id AS run_id FROM ai_runs
           WHERE user_id = ${actor.userId} AND capability = 'room_edit' AND nonce = ${e.nonce}
             AND params->>'project_id' = ${projectId} AND params->>'edit_id' <> ${editId}
             AND deleted_at IS NULL
           ORDER BY created_at DESC LIMIT 1`;
        if (first?.edit_id) {
          await this.db
            .sql`DELETE FROM workspace_edits WHERE id = ${editId} AND run_id IS NULL`.catch(
            () =>
              this.db
                .sql`UPDATE workspace_edits SET status = 'refused', failure_code = 'AI_RUN_IN_PROGRESS'
                           WHERE id = ${editId}`,
          );
          return { edit_id: first.edit_id, run_id: first.run_id, replayed: true };
        }
      }
      const code = err instanceof ApiError ? err.code : 'INTERNAL';
      await this.db.sql`
        UPDATE workspace_edits SET status = 'refused', failure_code = ${String(code).slice(0, 64)}
         WHERE id = ${editId}`;
      throw err;
    }
    await this.db.sql`UPDATE workspace_edits SET run_id = ${runId} WHERE id = ${editId}`;
    this.logger.log(
      JSON.stringify({
        event: 'workspace.edit',
        project_id: projectId,
        edit_id: editId,
        run_id: runId,
        kind: e.kind,
        scope: e.scope,
      }),
    );
    return { edit_id: editId, run_id: runId, replayed: false };
  }

  /** A label of the version's latest done segment run that the instruction names, if any. */
  private async namedSegment(
    userId: string,
    versionId: string,
    instruction: string,
  ): Promise<{ runId: string; label: string } | null> {
    const latest = await this.latestSegments(userId, versionId);
    if (!latest) return null;
    const words = ` ${instruction.toLowerCase().replace(/[^a-z0-9 ]/g, ' ')} `;
    const hit = latest.segments
      .map((s) => s.label)
      .sort((a, b) => b.length - a.length)
      .find(
        (l) => words.includes(` ${l.toLowerCase()} `) || words.includes(` ${l.toLowerCase()}s `),
      );
    return hit ? { runId: latest.runId, label: hit } : null;
  }

  /** The parts of the version's latest done segment run, if any. */
  private async latestSegments(
    userId: string,
    versionId: string,
  ): Promise<{ runId: string; segments: StoredSegment[] } | null> {
    const [r] = await this.db.sql<{ id: string; output: unknown }[]>`
      SELECT id, output FROM ai_runs
       WHERE user_id = ${userId} AND capability = 'room_segment' AND status = 'done' AND deleted_at IS NULL
         AND params->>'version_id' = ${versionId}
       ORDER BY created_at DESC LIMIT 1`;
    return r ? { runId: r.id, segments: this.parseSegments(r.output) } : null;
  }

  /**
   * The found parts that guard a picture: its own, else those of the nearest picture it was made
   * from. An edit leaves the rest of the picture where it was, so a part found before still counts.
   */
  private async nearestSegments(userId: string, versionId: string) {
    for (const v of await this.ancestors(versionId)) {
      const found = await this.latestSegments(userId, v.id);
      if (found && found.segments.length > 0) return found;
    }
    return null;
  }

  /** `POST .../segments`: cached per version and label set; not a use (rate limited by L-41). */
  async startSegments(
    actor: UserActor,
    projectId: string,
    rawBody: unknown,
    readingLabels: () => Promise<string[]>,
  ): Promise<{ run_id: string; replayed: boolean }> {
    await this.features.assertOn('ai_workspace_segmentation');
    const body = new ZodPipe(StartSegmentsRequest).transform(rawBody ?? {});
    await this.gateway.preflight(actor, 'room_segment');
    const version = await this.version(projectId, body.version_id);
    const labels = [
      ...new Set(
        [
          // AI-06: the surfaces first, so the reading's objects can never push one out.
          ...(body.surfaces ? SURFACE_SEGMENT_LABELS : []),
          ...(body.labels ?? (await readingLabels())),
        ]
          .map((l) => l.toLowerCase())
          .slice(0, 32),
      ),
    ]
      .sort()
      .slice(0, 32);
    const [cached] = await this.db.sql<{ id: string }[]>`
      SELECT id FROM ai_runs
       WHERE user_id = ${actor.userId} AND capability = 'room_segment' AND deleted_at IS NULL
         AND status IN ('queued', 'running', 'done')
         AND params->>'version_id' = ${version.id} AND params->'labels' = ${JSON.stringify(labels)}::jsonb
         AND created_at > now() - make_interval(days => ${SEGMENT_CACHE_DAYS})
       ORDER BY created_at DESC LIMIT 1`;
    if (cached) {
      // AI-05: the picture asked about last is the one the payload answers for (`segments`).
      if (await this.features.isOn('mvx_ai_object_edit'))
        await this.db.sql`
          UPDATE ai_runs SET params = params || jsonb_build_object('asked_at', now())
           WHERE id = ${cached.id}`;
      return { run_id: cached.id, replayed: true };
    }
    const started = await this.gateway.createRun(actor, {
      capability: 'room_segment',
      inputFileIds: [version.fileId],
      params: { project_id: projectId, version_id: version.id, labels },
      nonce: randomUUID(),
      baseVersionId: version.id,
      priority: 'interactive',
    });
    return { run_id: started.runId, replayed: started.replayed };
  }

  // ---- payload ---------------------------------------------------------------------------------

  async state(actor: UserActor): Promise<WorkspaceProject['edits_state']> {
    if (!(await this.features.isOn('ai_workspace_edits'))) return 'off';
    const s = await this.gateway
      .capabilityStatus(actor, 'room_edit')
      .catch(() => ({ enabled: false }));
    return s.enabled ? 'on' : 'not_set_up';
  }

  async list(projectId: string): Promise<WorkspaceEdit[]> {
    const rows = await this.db.sql<
      {
        id: string;
        base_version_id: string;
        kind: string;
        scope: string;
        instruction: string;
        status: string;
        run_id: string | null;
        result_version_id: string | null;
        failure_code: string | null;
        created_at: Date | string;
        run_status: string | null;
        progress: unknown;
        error_code: string | null;
        checks: unknown;
        params: unknown;
      }[]
    >`
      SELECT e.id, e.base_version_id, e.kind, e.scope, e.instruction, e.status, e.run_id,
             e.result_version_id, e.failure_code, e.created_at, r.status::text AS run_status,
             r.progress, r.error_code, r.params,
             (SELECT o.checks FROM ai_run_outputs o WHERE o.run_id = e.run_id LIMIT 1) AS checks
        FROM workspace_edits e LEFT JOIN ai_runs r ON r.id = e.run_id
       WHERE e.project_id = ${projectId}
       ORDER BY e.created_at DESC
       LIMIT ${EDITS_IN_PAYLOAD}`;
    // AHS-P06.7: the worded preservation result only while the photo tools switch is on, so an
    // installed phone app that parses strictly never meets the new field while it is off.
    const photoTools = rows.length > 0 && (await this.features.isOn('ahs_photo_tools'));
    // AI-06: the surface part of an edit, only for a client that says it reads it.
    const surfaces = clientHasFeature(CLIENT_FEATURE.aiSurfaces);
    return rows.map((r) => {
      const progress = json<Record<string, unknown>>(r.progress) ?? {};
      const runStatus = AiRunStatus.safeParse(r.run_status);
      const stage = AiStage.safeParse(progress.stage);
      // A run the reaper ended keeps the edit row `running`; the run is the truth then.
      let status = r.status as WorkspaceEdit['status'];
      let failure = r.failure_code;
      if ((status === 'queued' || status === 'running') && runStatus.success) {
        const s = runStatus.data;
        if (s === 'done') status = 'done';
        else if (s === 'cancelled') status = 'cancelled';
        else if (s !== 'queued' && s !== 'running' && s !== 'partial') {
          status = 'failed';
          failure = failure ?? r.error_code;
        } else if (s === 'running') status = 'running';
      }
      const checks = EditChecks.safeParse(withoutQuality(json(r.checks)));
      return {
        id: r.id,
        base_version_id: r.base_version_id,
        kind: r.kind as EditKind,
        scope: r.scope as EditScope,
        instruction: r.instruction,
        status,
        stage:
          status === 'refused'
            ? 'failed'
            : editStage(
                status === 'done' ? 'done' : runStatus.success ? runStatus.data : null,
                stage.success ? stage.data : undefined,
              ),
        run_id: r.run_id,
        result_version_id: r.result_version_id,
        failure_code: failure ? failure.slice(0, 64) : null,
        use_returned: progress.use_returned === true,
        current_moved: checks.success ? checks.data.current_moved : false,
        ...(photoTools ? outsideMark(r.checks) : {}),
        ...(surfaces ? surfacePart(r.params, r.checks) : {}),
        created_at: iso(r.created_at),
      };
    });
  }

  async uses(actor: UserActor): Promise<WorkspaceUses> {
    const [status, limits] = await Promise.all([
      this.gateway
        .capabilityStatus(actor, 'room_edit')
        .catch((): { enabled: boolean; remaining?: number; reset_at?: string } => ({
          enabled: false,
        })),
      this.settings.getOptional(SETTING.aiLimits.key, SETTING.aiLimits.schema),
    ]);
    const limit = limits?.room_edit;
    if (!limit || status.remaining === undefined) return {};
    return {
      remaining: status.remaining,
      limit: limit.count,
      ...(status.reset_at ? { reset_at: status.reset_at } : {}),
      period_days: limit.period_days,
    };
  }

  /** The version of this project whose objects were asked for last, or null. */
  private async lastAskedVersion(userId: string, currentVersionId: string): Promise<string | null> {
    const [r] = await this.db.sql<{ version_id: string }[]>`
      SELECT v.id AS version_id
        FROM redesign_versions c
        JOIN redesign_versions v ON v.project_id = c.project_id AND v.deleted_at IS NULL
        JOIN ai_runs r ON r.params->>'version_id' = v.id::text
       WHERE c.id = ${currentVersionId} AND r.user_id = ${userId}
         AND r.capability = 'room_segment' AND r.deleted_at IS NULL
       ORDER BY coalesce((r.params->>'asked_at')::timestamptz, r.created_at) DESC LIMIT 1`;
    return r?.version_id ?? null;
  }

  async segments(actor: UserActor, currentVersionId: string | null): Promise<WorkspaceSegments> {
    const empty = (state: WorkspaceSegments['state']): WorkspaceSegments => ({
      state,
      run_id: null,
      version_id: currentVersionId,
      items: [],
    });
    if (!(await this.features.isOn('ai_workspace_segmentation'))) return empty('off');
    const s = await this.gateway
      .capabilityStatus(actor, 'room_segment')
      .catch(() => ({ enabled: false }));
    if (!s.enabled) return empty('not_set_up');
    if (!currentVersionId) return empty('none');
    // AI-05: any picture of the project can be edited, so the objects are those of the picture asked
    // about last; `version_id` says which, and every client checks it against the one on screen.
    const versionId = (await this.features.isOn('mvx_ai_object_edit'))
      ? ((await this.lastAskedVersion(actor.userId, currentVersionId)) ?? currentVersionId)
      : currentVersionId;
    const [r] = await this.db.sql<{ id: string; status: string; output: unknown }[]>`
      SELECT id, status::text AS status, output FROM ai_runs
       WHERE user_id = ${actor.userId} AND capability = 'room_segment' AND deleted_at IS NULL
         AND params->>'version_id' = ${versionId}
       ORDER BY created_at DESC LIMIT 1`;
    if (!r) return empty('none');
    const state =
      r.status === 'done'
        ? 'ready'
        : r.status === 'queued' || r.status === 'running' || r.status === 'partial'
          ? 'loading'
          : 'failed';
    return {
      state,
      run_id: r.id,
      version_id: versionId,
      items:
        state === 'ready'
          ? this.parseSegments(r.output)
              .filter((x) => SegmentHitGrid.safeParse(x.hit_grid).success)
              .slice(0, 32)
          : [],
    };
  }
}
