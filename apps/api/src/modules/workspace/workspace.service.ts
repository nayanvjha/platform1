import { createHash, randomUUID } from 'node:crypto';
import { OUTPUT_NOT_DELETED } from '../ai/deleted-output';
import { gateConcept, gateErrorCode, gateWorkspaceRun } from '../ai/gate-answer';
import { aiOutputReview } from '../ai/output-review';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  INJECTION_RE,
  buildDesignReport,
  readingRoomKind,
  cleanKeepList,
  stripPii,
  type AiRegistry,
} from '@tatva/ai';
import {
  type ApproximateSceneResult,
  AiRunErrorCode,
  AiRunStatus,
  AiStage,
  ConceptChecks,
  withoutQuality,
  CreateWorkspaceProject,
  PromptAssistRequest,
  type PromptAssistResponse,
  GENERATION_SPEC_VERSION,
  GenerateConceptsRequest,
  CatalogueCategory,
  type ConceptDirection,
  GenerationSpec,
  PatchWorkspaceReading,
  applyReadingEdits,
  styleSpec,
  type ConceptDesignReport,
  type ConceptSimilarProducts,
  UpdateWorkspaceLocks,
  type WorkspaceLocks,
  UpdateWorkspaceRoomOptions,
  type WorkspaceRoomOptions,
  RoomFindingDetails,
  RoomProvenance,
  RoomReadingV3,
  RoomReadingV3Edits,
  RoomRedesignRequest,
  StartWorkspaceReading,
  mergeReadingEdits,
  summariseRoomReading,
  RoomType,
  UpdateWorkspaceSettings,
  WORKSPACE_MAX_CONCEPTS,
  WORKSPACE_MAX_REFERENCES,
  WORKSPACE_PROMPT_MAX,
  WORKSPACE_ROOM_TYPE_LABELS,
  WorkspaceProjectListQuery,
  WorkspaceSettings,
  fromRoomType,
  resolveWorkspaceSettings,
  toExplanationLines,
  toRoomType,
  workspaceRoomTypeList,
  workspaceRunStage,
  type WorkspaceLimits,
  type SurfaceEditsResponse,
  type WorkspaceProject,
  type WorkspaceProjectList,
  type WorkspaceProjectSummary,
  type WorkspaceReading,
  type WorkspaceRoomType,
  type WorkspaceRoomTypeList,
  type WorkspacePresets,
  type WorkspaceDesignSource,
  DESIGNS_PER_DAY,
  NEVER_GENERATED,
  ROOM_PRESETS,
  protectedKeepItems,
  type WorkspaceRun,
  type WorkspaceStyleList,
  type WorkspaceVastu,
  type CreateTurnResponse,
  type TurnDecisionResponse,
  type TurnPlanPreview,
  ShopPreferences,
  type ShopTheLook,
  type WorkspaceTurnList,
  type WorkspaceUses,
  CreateProjectMemoryRequest,
  type ProjectMemoryItem,
  type ProjectMemoryList,
  roomStateSuggestion,
  CLIENT_FEATURE,
} from '@tatva/contracts';
import { clientHasFeature } from '../../common/request-context';
import { type DbHandle } from '@tatva/db';
import { sql as dsql } from 'drizzle-orm';
import type { TransactionSql } from 'postgres';
import type { ZodType } from 'zod';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import {
  checkPhotoFlow,
  checkRedesignTools,
  flowBaseOf,
  withoutJob,
  withoutPhotoTools,
} from './redesign-tools';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { DB } from '../../infra/infra.module';
import { AiGatewayService } from '../ai/gateway.service';
import { RedesignVersionsService } from '../ai/redesign-versions.service';
import { RoomAnalysisService } from '../ai/capabilities/room-analysis';
import { RoomRedesignService } from '../ai/redesign.service';
import { AI_REGISTRY } from '../ai/registry.token';
import { RoomPhotosService } from '../ai/rooms.service';
import { projectAccess } from '../projects/project-access';
import { versionMeta, versionSources, withMeta, withSource } from './version-meta';
import { iso, isoOrNull, pgArray } from '../ai/sql-values';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { WorkspaceSceneService } from './workspace-scene.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { TaxonomyService } from '../taxonomy/taxonomy.service';
import { bridgeInstruction } from './bridge-instruction';
import { PromptAssistService } from './prompt-assist';
import { WorkspaceSurfaceEditsService } from './workspace-surface-edits.service';
import { WorkspaceTurnsService, type TurnHooks } from './workspace-turns.service';
import { addMemory, cleanMemoryText, listMemory, removeMemory } from './project-memory';
import { rememberKeep, storedPreferences, vastuPanel } from './preferences';
import { ShopLookService } from './shop-look.service';
import { IdeasService } from '../ideas/ideas.service';
import { ConceptProductsService } from './concept-products';
import { ROOM_OPTION_KEYS, storedRoomOptions, wallGuidance, withBudgetWords } from './room-options';
import { LOCKS_KEY, dedupeLocks, storedLocks } from './element-locks';
import { WorkspaceStylesService } from './workspace-styles.service';
import { WorkspaceEditsService, segmentLabels } from './workspace-edits.service';
import { WorkspaceReferencesService, toWorkspaceReference } from './workspace-references.service';
import { DatasetSignalsService } from './dataset-signals.service';

/**
 * ARD 07: workspace runs use compiler 3 and read the `room_redesign c3` fragments by version
 * (06 runs recorded c2 and compiler 2, and re-compile identically).
 */
export const WORKSPACE_PROMPT_VERSION = 'c4';
/** ARD 08: compiler 4 (v3 plus reference guidance and reference pictures with roles). */
export const WORKSPACE_COMPILER_VERSION = 4;
/**
 * LIVE-02 (F-2): compiler 5 (v4 plus the camera rule and the sacred object rules), used only while
 * `room_redesign c5` is the active prompt row (seed 069 leaves it inactive; staging switches it in a
 * recorded transaction, and switching c4 back on is the undo).
 */
export const WORKSPACE_PROMPT_VERSION_V5 = 'c5';
export const WORKSPACE_COMPILER_VERSION_V5 = 5;
/**
 * RR-5: compiler 6 (v5 plus the chat keep list in the preservation section), used only while
 * `room_redesign c6` is the active prompt row (seed 079 leaves it inactive; switching c5 back on is
 * the undo).
 */
export const WORKSPACE_PROMPT_VERSION_V6 = 'c6';
export const WORKSPACE_COMPILER_VERSION_V6 = 6;
/**
 * AIA-2 and AIA-3: compiler 7 (v6 plus the room function, fixed-element and framing rules, and the
 * room-type Auto styles with one different style per concept), used only while `room_redesign c7`
 * is the active prompt row (seed 080 leaves it inactive; switching c6 back on is the undo).
 */
export const WORKSPACE_PROMPT_VERSION_V7 = 'c7';
export const WORKSPACE_COMPILER_VERSION_V7 = 7;
/**
 * Compiler 8 (v7 plus window grilles, frames and wall appliances kept, and a strict mode that still
 * styles soft furnishings and declutters), used only while `room_redesign c8` is the active prompt
 * row (seed 082 leaves it inactive; switching c7 back on is the undo). AIA-3 Auto styles carry on.
 */
export const WORKSPACE_PROMPT_VERSION_V8 = 'c8';
export const WORKSPACE_COMPILER_VERSION_V8 = 8;
/**
 * AIA-6: compiler 9 (v8 plus personal and sentimental items kept like sacred objects, each piece's
 * type kept by mode, room logic from the reading's room kind, and warmer Auto styles for bedrooms),
 * used only while `room_redesign c9` is the active prompt row (seed 084 leaves it inactive;
 * switching c8 back on is the undo).
 */
export const WORKSPACE_PROMPT_VERSION_V9 = 'c9';
export const WORKSPACE_COMPILER_VERSION_V9 = 9;
/**
 * AIA-7: compiler 10 (v9 plus each door the reading saw kept with its face and covering, and small
 * wall-mounted and hanging items such as mirrors, clocks, shelves, hooks and switchboards kept in
 * strict and flexible), used only while `room_redesign c10` is the active prompt row (seed 086
 * leaves it inactive; switching c9 back on is the undo).
 */
export const WORKSPACE_PROMPT_VERSION_V10 = 'c10';
export const WORKSPACE_COMPILER_VERSION_V10 = 10;
/**
 * T2-5: compiler 11 (v10 plus the design knowledge in the style section: each palette colour's
 * job, about 60/30/10, and where each concept material goes with its local Indian option), used
 * only while `room_redesign c11` is the active prompt row (seed 090 leaves it inactive; switching
 * c10 back on is the undo).
 */
export const WORKSPACE_PROMPT_VERSION_V11 = 'c11';
export const WORKSPACE_COMPILER_VERSION_V11 = 11;
/** T2 lock elements: c11 plus the locks block (with no locks it sends exactly what c11 sends). */
export const WORKSPACE_PROMPT_VERSION_V12 = 'c12';
export const WORKSPACE_COMPILER_VERSION_V12 = 12;
/**
 * AHS-P06.1: compiler 13 (c12 plus the "What is this room now?" sentence), used only while
 * `room_redesign c13` is the active prompt row (seed 156 leaves it inactive; switching c12 back on
 * is the undo). With no room state it sends exactly what c12 sends.
 */
export const WORKSPACE_PROMPT_VERSION_V13 = 'c13';
export const WORKSPACE_COMPILER_VERSION_V13 = 13;
/**
 * AHS-P06.5 part 2: compiler 14 (c13 plus the redesign-side reference tools: a sketch or white
 * model base, style from a picture, furnish with my items and soft furnishings only), used only
 * while `room_redesign c14` is the active prompt row (seed 164 leaves it inactive; switching c13
 * back on is the undo). With no tool and no base kind it sends exactly what c13 sends.
 */
export const WORKSPACE_PROMPT_VERSION_V14 = 'c14';
export const WORKSPACE_COMPILER_VERSION_V14 = 14;
/**
 * AHS-P06.6: compiler 15 (c14 plus the guided photo flows: room renovation and old home renewal in
 * two passes, and the front of a house), used only while `room_redesign c15` is the active prompt
 * row (seed 167 leaves it inactive; switching c14 back on is the undo). With no flow it sends
 * exactly what c14 sends.
 */
export const WORKSPACE_PROMPT_VERSION_V15 = 'c15';
export const WORKSPACE_COMPILER_VERSION_V15 = 15;
/**
 * Compiler 16 (the member's own words first): c15 with the same words, where a long instruction
 * lets the room facts, the negative list, the style's detail, the preferences and the room logic
 * give way before the member's sentence is cut. Used only while `room_redesign c16` is the active
 * prompt row (seed 376 leaves it inactive; switching c15 back on is the undo). It counts as c15 for
 * the guided photo flows and the redesign tools (their checks ask for at least that compiler).
 */
export const WORKSPACE_PROMPT_VERSION_V16 = 'c16';
export const WORKSPACE_COMPILER_VERSION_V16 = 16;
/**
 * AI-04: compiler 17 (c16 plus the job block: where furniture may stand, and keeping what is
 * there), used only while `room_redesign c17` is the active prompt row (seed 390 leaves it
 * inactive; switching the earlier row back on is the undo). With no job it sends exactly what c16
 * sends. It counts as c15 for the guided photo flows and the redesign tools.
 */
export const WORKSPACE_PROMPT_VERSION_V17 = 'c17';
export const WORKSPACE_COMPILER_VERSION_V17 = 17;

/** AI-04: the furniture a finished reading saw, in words, with the person's corrections applied. */
export function keptFurniture(reading: WorkspaceReading | null): string[] {
  if (!reading || reading.status !== 'done' || !reading.v3 || reading.refusal) return [];
  return applyReadingEdits(reading.v3, reading.edits).furniture.map((f) =>
    f.category.replace(/-/g, ' '),
  );
}

/** The prompt and compiler a new workspace generation records, from the active prompt row. */
export function workspaceCompiler(activePrompt: string | null): {
  promptVersion: string;
  compilerVersion: 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17;
} {
  if (activePrompt === WORKSPACE_PROMPT_VERSION_V17)
    return {
      promptVersion: WORKSPACE_PROMPT_VERSION_V17,
      compilerVersion: WORKSPACE_COMPILER_VERSION_V17,
    };
  if (activePrompt === WORKSPACE_PROMPT_VERSION_V16)
    return {
      promptVersion: WORKSPACE_PROMPT_VERSION_V16,
      compilerVersion: WORKSPACE_COMPILER_VERSION_V16,
    };
  if (activePrompt === WORKSPACE_PROMPT_VERSION_V15)
    return {
      promptVersion: WORKSPACE_PROMPT_VERSION_V15,
      compilerVersion: WORKSPACE_COMPILER_VERSION_V15,
    };
  if (activePrompt === WORKSPACE_PROMPT_VERSION_V14)
    return {
      promptVersion: WORKSPACE_PROMPT_VERSION_V14,
      compilerVersion: WORKSPACE_COMPILER_VERSION_V14,
    };
  if (activePrompt === WORKSPACE_PROMPT_VERSION_V13)
    return {
      promptVersion: WORKSPACE_PROMPT_VERSION_V13,
      compilerVersion: WORKSPACE_COMPILER_VERSION_V13,
    };
  if (activePrompt === WORKSPACE_PROMPT_VERSION_V12)
    return {
      promptVersion: WORKSPACE_PROMPT_VERSION_V12,
      compilerVersion: WORKSPACE_COMPILER_VERSION_V12,
    };
  if (activePrompt === WORKSPACE_PROMPT_VERSION_V11)
    return {
      promptVersion: WORKSPACE_PROMPT_VERSION_V11,
      compilerVersion: WORKSPACE_COMPILER_VERSION_V11,
    };
  if (activePrompt === WORKSPACE_PROMPT_VERSION_V10)
    return {
      promptVersion: WORKSPACE_PROMPT_VERSION_V10,
      compilerVersion: WORKSPACE_COMPILER_VERSION_V10,
    };
  if (activePrompt === WORKSPACE_PROMPT_VERSION_V9)
    return {
      promptVersion: WORKSPACE_PROMPT_VERSION_V9,
      compilerVersion: WORKSPACE_COMPILER_VERSION_V9,
    };
  if (activePrompt === WORKSPACE_PROMPT_VERSION_V8)
    return {
      promptVersion: WORKSPACE_PROMPT_VERSION_V8,
      compilerVersion: WORKSPACE_COMPILER_VERSION_V8,
    };
  if (activePrompt === WORKSPACE_PROMPT_VERSION_V7)
    return {
      promptVersion: WORKSPACE_PROMPT_VERSION_V7,
      compilerVersion: WORKSPACE_COMPILER_VERSION_V7,
    };
  if (activePrompt === WORKSPACE_PROMPT_VERSION_V6)
    return {
      promptVersion: WORKSPACE_PROMPT_VERSION_V6,
      compilerVersion: WORKSPACE_COMPILER_VERSION_V6,
    };
  return activePrompt === WORKSPACE_PROMPT_VERSION_V5
    ? { promptVersion: WORKSPACE_PROMPT_VERSION_V5, compilerVersion: WORKSPACE_COMPILER_VERSION_V5 }
    : { promptVersion: WORKSPACE_PROMPT_VERSION, compilerVersion: WORKSPACE_COMPILER_VERSION };
}
import {
  filedIn,
  firstSetRedesign,
  listProjects,
  mainPhoto,
  ownProject,
  projectOutput,
  projectRuns,
  readingRoomType,
  redesignSource,
  runOutputs,
  setHoldingFile,
  type ProjectRow,
} from './workspace-sql';

const PAGE = 50;

/**
 * AIA-6: a finished reading's v3 with the member's own corrections applied (the room type they
 * set wins), or null. This is what the phone shows and what the worker compiles from.
 */
export function readingWithEdits(reading: WorkspaceReading | null): RoomReadingV3 | null {
  if (!reading || reading.status !== 'done' || !reading.v3 || reading.refusal) return null;
  return applyReadingEdits(reading.v3, reading.edits);
}

/** jsonb read through the raw client may arrive as text (sql-values.ts); this reads both. */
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

function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  return new ZodPipe(schema).transform(body ?? {});
}

function encodeCursor(at: string, id: string): string {
  return Buffer.from(JSON.stringify({ at, id })).toString('base64url');
}

function decodeCursor(raw: string | undefined): { at: string; id: string } | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as {
      at?: unknown;
      id?: unknown;
    };
    if (
      typeof v.at === 'string' &&
      !Number.isNaN(Date.parse(v.at)) &&
      typeof v.id === 'string' &&
      /^[0-9a-f-]{36}$/i.test(v.id)
    ) {
      return { at: v.at, id: v.id };
    }
  } catch {
    // fall through
  }
  throw new ApiError('INVALID_CURSOR');
}

/** The default title: "<room> redesign" with the room's label (04-COPY.md), else "Room redesign". */
function defaultTitle(room: WorkspaceRoomType): string {
  return room === 'auto' ? 'Room redesign' : `${WORKSPACE_ROOM_TYPE_LABELS[room]} redesign`;
}

function storedRoomType(value: string | null): RoomType | null {
  const parsed = RoomType.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * ARD 03C: the AI Redesign workspace API (D-ARD-01, D-ARD-02). A workspace project is a
 * `design_projects` row with `kind = 'workspace'`; generation is a `room_redesign` run through the
 * existing redesign path (gateway, J-30, versions), with the instruction built by the compiler
 * version 1 bridge from a stored `GenerationSpec`. Every route checks `ai_workspace` first (404
 * while off), then the owner (404 for any miss), then the body.
 */
@Injectable()
export class WorkspaceService {
  private readonly logger = new Logger(WorkspaceService.name);

  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly features: FeatureFlagsService,
    private readonly settings: SettingsService,
    private readonly gateway: AiGatewayService,
    private readonly redesigns: RoomRedesignService,
    private readonly versions: RedesignVersionsService,
    private readonly rooms: RoomPhotosService,
    private readonly roomAnalysis: RoomAnalysisService,
    private readonly taxonomy: TaxonomyService,
    private readonly idempotency: IdempotencyService,
    @Inject(AI_REGISTRY) private readonly registry: AiRegistry,
    private readonly assist: PromptAssistService,
    private readonly styleLibrary: WorkspaceStylesService,
    private readonly references: WorkspaceReferencesService,
    private readonly edits: WorkspaceEditsService,
    private readonly turns: WorkspaceTurnsService,
    private readonly scenes: WorkspaceSceneService,
    private readonly conceptProducts: ConceptProductsService,
    private readonly signals: DatasetSignalsService,
    private readonly surfaceEdits: WorkspaceSurfaceEditsService,
    private readonly shop: ShopLookService,
    private readonly ideas: IdeasService,
  ) {}

  /** 404 unless `ai_workspace` is on; every route calls it first. */
  assertWorkspaceOn(): Promise<void> {
    return this.features.assertOn('ai_workspace');
  }

  /** AI-01: the public sample rooms are part of the guided entry. */
  async assertSamplesOn(): Promise<void> {
    await this.assertWorkspaceOn();
    await this.features.assertOn('mvx_ai_designer_entry');
  }

  private async own(actor: UserActor, projectId: string): Promise<ProjectRow> {
    const row = await ownProject(this.db.sql, actor.userId, projectId);
    if (!row) throw new ApiError('NOT_FOUND');
    return row;
  }

  // ---- reads -----------------------------------------------------------------------------------

  async list(actor: UserActor, rawQuery: unknown): Promise<WorkspaceProjectList> {
    await this.assertWorkspaceOn();
    const query = parseBody(WorkspaceProjectListQuery, rawQuery);
    const rows = await listProjects(
      this.db.sql,
      actor.userId,
      PAGE + 1,
      decodeCursor(query.before),
    );
    const page = rows.slice(0, PAGE);
    const last = page.at(-1);
    return {
      items: page.map((r) => this.summary(r)),
      next: rows.length > PAGE && last ? encodeCursor(last.activity_at, last.id) : null,
    };
  }

  async get(actor: UserActor, projectId: string): Promise<WorkspaceProject> {
    await this.assertWorkspaceOn();
    await this.own(actor, projectId);
    await this.db.sql`
      UPDATE design_projects SET last_opened_at = now() WHERE id = ${projectId}`;
    return this.payload(actor, await this.own(actor, projectId));
  }

  /** ARD 07: the fifteen workspace style specs plus Auto (`WorkspaceStylesService`). */
  styles(): Promise<WorkspaceStyleList> {
    return this.styleLibrary.list();
  }

  /**
   * AI-03 (`GET /workspace/presets`): the 13 room presets from contracts, the styles tested so far
   * (`ai.styles_tested`, empty until AI-11 records them) and the items never generated.
   */
  async presets(): Promise<WorkspacePresets> {
    const tested = await this.settings
      .getOptional(SETTING.aiStylesTested.key, SETTING.aiStylesTested.schema)
      .catch(() => undefined);
    return {
      presets: [...ROOM_PRESETS],
      tested_styles: tested?.slugs ?? [],
      tested_at: tested?.tested_at ?? null,
      never_generated: [...NEVER_GENERATED],
    };
  }

  roomTypes(): WorkspaceRoomTypeList {
    return workspaceRoomTypeList();
  }

  // ---- writes ----------------------------------------------------------------------------------

  /**
   * `POST /workspace/projects`. From a saved room, from one own clean photo (a one-photo saved room
   * is made first, so generation always has a set), or from an earlier redesign (hand-off; a second
   * hand-off answers the same project with 200).
   */
  async create(
    actor: UserActor,
    rawBody: unknown,
    key: string | undefined,
  ): Promise<{ status: number; project: WorkspaceProject }> {
    await this.assertWorkspaceOn();
    const body = parseBody(CreateWorkspaceProject, rawBody);
    if (body.from_redesign_run_id)
      return this.handOff(actor, body.from_redesign_run_id, body.title);
    const homeProjectId = body.home_project_id ?? null;
    if (homeProjectId) {
      // G-12 gap: the picker exists only with `studio_workspace_v2`; checked before any saved room
      // is made, and again under a row lock inside the transaction.
      if (!(await this.features.isOn('studio_workspace_v2'))) {
        throw new ApiError('VALIDATION_FAILED', {
          issues: [{ path: '$.home_project_id', rule: 'not_available' }],
        });
      }
      await this.homeProjectFor(this.db.db, actor, homeProjectId, false);
    }
    // AI-01: the guided flow's rules, before any saved room is made.
    const guided = await this.features.isOn('mvx_ai_designer_entry');
    if (body.source && !guided)
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.source', rule: 'not_available' }],
      });
    const from = body.source ? await this.designSource(actor, body.source) : null;

    let setId: string;
    if (body.source_photo_set_id) {
      // Owner check (404) and the room_upload switch, through the saved-room service.
      setId = (await this.rooms.get(actor, body.source_photo_set_id)).id;
    } else {
      const fileId = body.source_file_id!;
      const [file] = await this.db.sql<{ id: string }[]>`
        SELECT id FROM files
         WHERE id = ${fileId} AND owner_user_id = ${actor.userId} AND purpose = 'ai_input'
           AND scan_status = 'clean' AND deleted_at IS NULL`;
      if (!file) throw new ApiError('NOT_FOUND');
      // A photo is in one saved room at most: reuse it, so a retried request makes no second room.
      setId =
        (await setHoldingFile(this.db.sql, actor.userId, fileId)) ??
        (await this.rooms.create(actor, { file_ids: [fileId] })).id;
    }
    const sourceFileId = await mainPhoto(this.db.sql, setId);
    if (!sourceFileId) throw new ApiError('NOT_FOUND');
    const reading = storedRoomType(await readingRoomType(this.db.sql, setId));
    const roomType: RoomType = reading ?? 'other';
    const title = body.title ?? defaultTitle(fromRoomType(roomType));

    const result = await this.db.db.transaction(async (tx) => {
      if (homeProjectId) await this.homeProjectFor(tx, actor, homeProjectId, true);
      return this.idempotency.run(
        tx,
        { userId: actor.userId, scope: 'POST /workspace/projects', key, body },
        async () => {
          if (guided) await this.assertDesignsToday(tx, actor.userId);
          const rows = (await tx.execute(dsql`
            INSERT INTO design_projects (owner_user_id, title, room_type, kind, workspace_settings,
                                         source_photo_set_id, source_file_id, last_opened_at,
                                         source_idea_id, attribution, workspace_source)
            VALUES (${actor.userId}, ${title}, ${roomType}::room_type, 'workspace', '{}'::jsonb,
                    ${setId}, ${sourceFileId}, now(), ${from?.ideaId ?? null},
                    ${from?.attribution ? JSON.stringify(from.attribution) : null}::jsonb,
                    ${body.source ? JSON.stringify(body.source) : null}::jsonb)
            RETURNING id`)) as unknown as { id: string }[];
          const id = rows[0]!.id;
          if (homeProjectId) {
            // G-12 gap: link, never move (as canvas create): the room photo becomes a `file` asset
            // of the home project with `source_kind 'studio'` (a member upload is 'upload'), which
            // is how deleting the design finds it again. Provenance keeps to the existing keys.
            const provenance = JSON.stringify({ origin: 'studio', linked_by: 'member' });
            const linked = (await tx.execute(dsql`
              INSERT INTO project_assets (project_id, kind, file_id, title, source_kind, provenance, added_by)
              VALUES (${homeProjectId}, 'file', ${sourceFileId}, ${title.slice(0, 120)}, 'studio',
                      ${provenance}::jsonb, ${actor.userId})
              ON CONFLICT DO NOTHING
              RETURNING id`)) as unknown as { id: string }[];
            if (linked.length > 0) {
              await tx.execute(dsql`
                UPDATE home_projects SET last_activity_at = now(), updated_at = updated_at
                 WHERE id = ${homeProjectId}`);
            }
          }
          return { status: 201, resourceType: 'workspace_project', resourceId: id, body: id };
        },
        (_type, id) => Promise.resolve(id),
      );
    });
    return {
      status: result.status,
      project: await this.payload(actor, await this.own(actor, result.body)),
    };
  }

  /**
   * AI-01: checks that the caller may start from this idea or moodboard (404 otherwise), and gives
   * the idea's maker for the design's existing attribution. Reads only; no picture is copied.
   */
  private async designSource(
    actor: UserActor,
    source: WorkspaceDesignSource,
  ): Promise<{ ideaId: string | null; attribution: Record<string, string> | null }> {
    if (source.kind === 'idea') {
      const idea = await this.ideas.detail(actor, source.id);
      return {
        ideaId: idea.id,
        attribution: {
          professional_name: idea.professional.display_name,
          professional_slug: idea.professional.slug,
        },
      };
    }
    if (source.kind === 'moodboard') {
      const [mine] = await this.db.sql<{ id: string }[]>`
        SELECT id FROM boards
         WHERE id = ${source.id} AND owner_user_id = ${actor.userId} AND deleted_at IS NULL
        UNION ALL
        SELECT id FROM canvas_documents
         WHERE id = ${source.id} AND owner_user_id = ${actor.userId} AND deleted_at IS NULL`;
      if (!mine) throw new ApiError('NOT_FOUND');
    }
    return { ideaId: null, attribution: null };
  }

  /** AI-01 (section 8): at most `DESIGNS_PER_DAY` new designs in 24 hours, deleted ones included. */
  private async assertDesignsToday(
    tx: Parameters<Parameters<DbHandle['db']['transaction']>[0]>[0],
    userId: string,
  ): Promise<void> {
    // The owner's row lock makes two starts at once count each other.
    await tx.execute(dsql`SELECT 1 FROM users WHERE id = ${userId} FOR UPDATE`);
    const [row] = (await tx.execute(dsql`
      SELECT count(*)::int AS n,
             ceil(extract(epoch FROM min(created_at) + interval '24 hours' - now()))::int AS wait_s
        FROM design_projects
       WHERE owner_user_id = ${userId} AND kind = 'workspace'
         AND created_at > now() - interval '24 hours'`)) as unknown as {
      n: number;
      wait_s: number | null;
    }[];
    if (Number(row?.n ?? 0) >= DESIGNS_PER_DAY) {
      const wait = Math.max(1, Number(row?.wait_s ?? 3600));
      throw new ApiError('RATE_LIMITED', { retry_after_s: wait }, undefined, {
        'Retry-After': String(wait),
      });
    }
  }

  /**
   * G-12 gap: the home project a new design is added to. Edit rights (owner or editor) or 404
   * PROJECT_NOT_FOUND; an archived project is 409 PROJECT_ARCHIVED (`projectAccess`, as canvas).
   */
  private async homeProjectFor(
    runner: Parameters<typeof projectAccess>[0],
    actor: UserActor,
    homeProjectId: string,
    lock: boolean,
  ): Promise<void> {
    const head = await projectAccess(runner, actor.userId, homeProjectId, 'edit', { lock });
    if (head.archived) throw new ApiError('PROJECT_ARCHIVED');
  }

  private async handOff(
    actor: UserActor,
    runId: string,
    title: string | undefined,
  ): Promise<{ status: number; project: WorkspaceProject }> {
    const source = await redesignSource(this.db.sql, actor.userId, runId);
    if (!source) throw new ApiError('NOT_FOUND');
    if (source.kind !== 'workspace') {
      // A revision has no saved room of its own: the project's first redesign from a room has it.
      const root = source.set_id
        ? { set_id: source.set_id, source_file_id: source.source_file_id }
        : await firstSetRedesign(this.db.sql, source.project_id);
      const settings = this.settingsFromRequest(json(source.request));
      const updated = await this.db.sql<{ id: string }[]>`
        UPDATE design_projects
           SET kind = 'workspace', source_photo_set_id = ${root?.set_id ?? null},
               source_file_id = ${root?.source_file_id ?? null},
               workspace_settings = ${JSON.stringify(settings)}::jsonb,
               title = coalesce(${title ?? null}, title),
               last_opened_at = now(), updated_at = now()
         WHERE id = ${source.project_id} AND owner_user_id = ${actor.userId} AND kind <> 'workspace'
        RETURNING id`;
      if (updated.length > 0) {
        return {
          status: 201,
          project: await this.payload(actor, await this.own(actor, source.project_id)),
        };
      }
    }
    // Already a workspace project (this hand-off ran before): the same project, 200.
    return {
      status: 200,
      project: await this.payload(actor, await this.own(actor, source.project_id)),
    };
  }

  /** A redesign's stored request as a settings draft (only what maps exactly). */
  private settingsFromRequest(request: unknown): WorkspaceSettings {
    const parsed = RoomRedesignRequest.safeParse(request);
    if (!parsed.success) return {};
    const r = parsed.data;
    const draft: WorkspaceSettings = {
      preservation: r.budget === 'makeover' ? 'flexible' : 'strict',
      concepts: Math.min(Math.max(r.variations, 1), WORKSPACE_MAX_CONCEPTS),
      ...(r.style_id ? { style_id: r.style_id } : {}),
      ...(r.description ? { prompt: r.description } : {}),
    };
    const checked = WorkspaceSettings.safeParse(draft);
    return checked.success ? checked.data : {};
  }

  async update(actor: UserActor, projectId: string, rawBody: unknown): Promise<WorkspaceProject> {
    await this.assertWorkspaceOn();
    await this.own(actor, projectId);
    const body = parseBody(UpdateWorkspaceSettings, rawBody);
    // AHS-P06.1: the room state is not stored while `ahs_photo_tools` is off.
    if (body.settings) body.settings = await this.photoToolSettings(body.settings);
    if (body.settings) await this.checkDraft(body.settings, body.settings.concepts);
    await this.db.sql.begin(async (tx) => {
      if (body.title !== undefined) {
        await tx`UPDATE design_projects SET title = ${body.title}, updated_at = now() WHERE id = ${projectId}`;
      }
      if (body.settings) await this.saveDraft(tx, projectId, body.settings);
    });
    return this.payload(actor, await this.own(actor, projectId));
  }

  async remove(actor: UserActor, projectId: string): Promise<void> {
    await this.assertWorkspaceOn();
    await this.own(actor, projectId);
    // Soft delete; runs and files follow the retention rules (03A, D-ARD-04). G-12 gap: the room
    // photo links Studio made in home projects go with it, unless another live design of this
    // member still starts from that photo (an upload of the same photo is 'upload' and stays).
    await this.db.sql.begin(async (tx) => {
      const [gone] = await tx<{ source_file_id: string | null }[]>`
        UPDATE design_projects SET deleted_at = now(), updated_at = now()
         WHERE id = ${projectId} AND owner_user_id = ${actor.userId} AND deleted_at IS NULL
        RETURNING source_file_id`;
      if (!gone?.source_file_id) return;
      await tx`
        UPDATE project_assets a SET deleted_at = now()
         WHERE a.kind = 'file' AND a.source_kind = 'studio' AND a.deleted_at IS NULL
           AND a.file_id = ${gone.source_file_id} AND a.added_by = ${actor.userId}
           AND NOT EXISTS (SELECT 1 FROM design_projects d
                            WHERE d.owner_user_id = ${actor.userId} AND d.deleted_at IS NULL
                              AND d.kind = 'workspace' AND d.source_file_id = ${gone.source_file_id})`;
    });
  }

  /**
   * `POST /workspace/projects/:id/generations`. Order: flag (404), owner (404), body (400), the
   * gateway's refusals (503, 403) before any write, the concepts cap (400), then the spec row, the
   * run (dedupe, quota 429, envelope 503, active run 409) and the redesign row.
   */
  async generate(
    actor: UserActor,
    projectId: string,
    rawBody: unknown,
    /** RR-5 (chat only, server side): what the member asked to keep unchanged in the chat. */
    opts: { keepList?: string[]; locked?: boolean; key?: string; proposal?: string } = {},
  ): Promise<{ run: WorkspaceRun; replayed: boolean }> {
    await this.assertWorkspaceOn();
    const project = await this.own(actor, projectId);
    const body = parseBody(GenerateConceptsRequest, rawBody);
    // T2 lock elements: the stored locks and their version's picture as the base (checked before
    // the gateway, so no use is spent on a lock list that cannot run).
    const lockBase = opts.locked ? await this.lockBase(project) : null;
    await this.gateway.preflight(actor, 'room_redesign');
    // AHS-P06.1: the room state is neither stored nor sent while `ahs_photo_tools` is off.
    body.settings = await this.photoToolSettings(body.settings);
    // AHS-P06.6: the pass and the chosen first-pass picture ride only with the switch on (the flow
    // itself went with the settings above). Checked before anything is written or spent.
    const photoFlowsOn =
      body.photo_pass !== undefined || body.base_version_id !== undefined
        ? await this.features.isOn('ahs_photo_tools')
        : false;
    const photoPass = photoFlowsOn ? body.photo_pass : undefined;
    const continueFrom = photoFlowsOn ? body.base_version_id : undefined;
    checkPhotoFlow({
      flow: body.settings.photo_flow,
      pass: photoPass,
      baseVersionId: continueFrom,
      locked: lockBase !== null,
    });
    const flowBase = continueFrom
      ? flowBaseOf(
          await this.generatedVersion(projectId, continueFrom).catch(() => null),
          await this.passOfVersion(projectId, continueFrom),
          body.settings.photo_flow,
        )
      : null;
    await this.checkDraft(body.settings, body.concepts);
    // AI-04 FR-9: no run for a photo the reading says is not a room (before anything is spent). The
    // house front flow photographs a house on purpose, so it is left alone.
    if (
      body.settings.photo_flow !== 'exterior_redesign' &&
      (await this.features.isOn('mvx_ai_modes')) &&
      (await this.readingOf(actor, project))?.refusal === 'not_a_room'
    )
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.source_photo_set_id', rule: 'not_a_room' }],
      });
    if (!project.source_photo_set_id) {
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.source_photo_set_id', rule: 'no_photo' }],
      });
    }
    // RR-8: the band asked for now (null: none), else the one saved in the room options. A request
    // from an older app has no key, so it uses the saved band (none unless the member chose one).
    const band =
      body.budget_band !== undefined
        ? body.budget_band
        : storedRoomOptions(json(project.workspace_settings)).budget_band;
    await this.db.sql.begin(async (tx) => {
      await this.saveDraft(tx, projectId, body.settings);
      if (body.budget_band !== undefined)
        await this.saveRoomOptions(tx, projectId, { budget_band: body.budget_band });
    });

    const resolved = resolveWorkspaceSettings(body.settings);
    // Personal details are stripped before the spec is stored or sent (as the gateway does).
    const promptText = stripPii(resolved.prompt_text).text;
    // RR-8: the band's words follow the member's words in the brief and picture prompt only; the
    // saved draft and the redesign row's display request keep the member's own words.
    const limits = await this.limits();
    const specText = withBudgetWords(
      promptText,
      band,
      Math.min(limits.prompt_max_chars, WORKSPACE_PROMPT_MAX),
    );
    let styleName: string | null = null;
    let styleSlug: string | null = null;
    if (resolved.style_id) {
      // ARD 07: workspace styles (spec, not inactive) or an older active style.
      const style = await this.styleLibrary.resolve(resolved.style_id);
      if (!style) {
        throw new ApiError('VALIDATION_FAILED', {
          issues: [{ path: '$.settings.style_id', rule: 'unknown_style' }],
        });
      }
      styleName = style.name;
      styleSlug = style.slug;
    }
    // AHS-P06.6: the first pass empties or cleans up the room and sends no extra picture.
    const refs =
      photoPass === 'clear'
        ? { references: [], images: [], asWords: 0, moodboards: [] }
        : await this.references.forGeneration(projectId, resolved.preservation);
    // ARD 07: the stored preferences are frozen into the spec (the draft never carries them in).
    const content = {
      ...resolved,
      prompt_text: specText,
      concepts: body.concepts,
      // ARD 08: the project's ready references (rows are the truth; a draft's list is not used).
      references: refs.references,
      style_slug: styleSlug,
      preferences: storedPreferences(json(project.workspace_settings)),
      // AHS-P06.1: only when the member said it (and the switch is on); absent keeps the spec,
      // the nonce and the instruction exactly as before.
      ...(body.settings.room_state ? { room_state: body.settings.room_state } : {}),
      // AHS-P06.5 part 2: the same rule for the redesign tool and the base kind.
      ...(body.settings.photo_tool ? { photo_tool: body.settings.photo_tool } : {}),
      ...(body.settings.base_kind ? { base_kind: body.settings.base_kind } : {}),
      // AHS-P06.6: the guided flow and its first pass, by the same rule.
      ...(body.settings.photo_flow ? { photo_flow: body.settings.photo_flow } : {}),
      ...(photoPass ? { photo_pass: photoPass } : {}),
      // AI-04: the job, and the furniture choice of a Redesign job (stripped above while off).
      ...(body.settings.job ? { job: body.settings.job } : {}),
      ...(body.settings.job === 'redesign'
        ? { keep_furniture: body.settings.keep_furniture !== false }
        : {}),
    };
    // RR-5: the chat keep list rides in the run params (not the spec); an empty list changes nothing.
    // AI-04 "Keep my furniture": the pieces the reading saw (with the person's corrections) join
    // the keep list, from the server's own reading and never from the request.
    const furniture =
      content.keep_furniture === true ? keptFurniture(await this.readingOf(actor, project)) : [];
    // AI-03 (FR-4): a pooja room's mandir, idols and sacred symbols always join the keep list.
    const sacred =
      protectedKeepItems(content.room_type).length && (await this.features.isOn('mvx_ai_looks'))
        ? protectedKeepItems(content.room_type)
        : [];
    const keepList = cleanKeepList([...sacred, ...(opts.keepList ?? []), ...furniture]);
    // A double press with the same settings dedupes; Try again (`regenerate`) is always new. A
    // different keep list is a different request.
    // T2: a locked regenerate is a different request from a plain one (locks and base version).
    // AHS-P06.6: a design pass from a chosen first-pass picture is a different request from one
    // from the room photo ("Skip").
    const lockKey = lockBase
      ? { locks: lockBase.elements, base_version_id: lockBase.versionId }
      : flowBase
        ? { base_version_id: flowBase.versionId }
        : {};
    // AI-08: a chat proposal is its own request. The same change asked for again, after a failure or
    // after it was made, is a new proposal and a new run; one proposal never makes two.
    // One press is one run: a press sent again with its own key is answered with the run it started.
    const nonce = body.regenerate
      ? opts.key
        ? createHash('sha256').update(`${projectId}:${opts.key}`).digest('hex')
        : randomUUID()
      : createHash('sha256')
          .update(
            JSON.stringify(
              sortKeys({
                ...content,
                ...(keepList.length ? { keep_list: keepList } : {}),
                ...lockKey,
                ...(opts.proposal ? { proposal: opts.proposal } : {}),
              }),
            ),
          )
          .digest('hex');
    // Checked here so a bad control never reaches the worker (the worker builds the stored spec).
    GenerationSpec.parse({
      spec_version: GENERATION_SPEC_VERSION,
      ...content,
      directions: [],
      nonce,
      flags: { injection_suspected: INJECTION_RE.test(promptText) },
    });
    // ARD 06 (R-10, amendment 8): compiler 2. The API stores the controls, not an instruction;
    // the J-30 brief step makes the `workspace_specs` row and links it to the run. The bridge is
    // kept only for the redesign row's display request (budget and keep words).
    const bridge = bridgeInstruction(
      { ...content, spec_version: GENERATION_SPEC_VERSION, directions: [], nonce },
      styleName,
    );
    const readingRunId = await this.readingRunId(project);
    const compiler = workspaceCompiler(await this.gateway.promptVersion('room_redesign'));
    // T2: only compiler 12 states the locks; with c11 or older active the run would ignore them.
    if (lockBase && compiler.compilerVersion < WORKSPACE_COMPILER_VERSION_V12)
      throw new ApiError('AI_DISABLED', { reason: 'not_set_up' });
    // AHS-P06.5 part 2: only compiler 14 states the tool and the base kind (the switch is on here,
    // or `photoToolSettings` dropped both).
    checkRedesignTools(content, compiler.compilerVersion);
    const palettes = await this.references.moodboardPalettes(actor, refs.moodboards);
    const started = await this.redesigns.startForWorkspace(actor, {
      projectId,
      setId: project.source_photo_set_id,
      ...(lockBase ? { inputFileIds: [lockBase.fileId] } : {}),
      // AHS-P06.6: "Continue from this": the chosen first-pass picture is this run's first picture.
      ...(flowBase ? { inputFileIds: [flowBase.fileId] } : {}),
      workspaceParams: {
        compiler_version: compiler.compilerVersion,
        workspace: true,
        controls: content,
        nonce,
        reading_run_id: readingRunId,
        style_name: styleName,
        references_as_words: refs.asWords,
        // QA-03 FR-2: which moodboards the references came from. A record only: the worker does not
        // read it, and the references above already tell one request from another.
        ...(refs.moodboards.length ? { moodboard_document_ids: refs.moodboards } : {}),
        ...(keepList.length ? { keep_list: keepList } : {}),
        ...(lockBase ? { locks: lockBase.elements, base_version_id: lockBase.versionId } : {}),
        // AHS-P06.6: recorded for the history; the worker's locked-run check needs locks too.
        ...(flowBase ? { base_version_id: flowBase.versionId } : {}),
        // AIA-3 (compiler 7 and later): "More like this" asks the worker for a look not shown before.
        ...(compiler.compilerVersion >= WORKSPACE_COMPILER_VERSION_V7 && body.regenerate
          ? { regenerate: true }
          : {}),
      },
      // QA-03 FR-2: the colours those moodboards showed when Go was pressed.
      ...(palettes.length ? { recordParams: { moodboard_palettes: palettes } } : {}),
      ...(refs.images.length ? { memberReferences: refs.images } : {}),
      promptVersion: compiler.promptVersion,
      choices: {
        description: promptText,
        style_id: content.style_id,
        style_name: styleName,
        budget: bridge.budget,
        keep: bridge.keep,
      },
      concepts: content.concepts,
      nonce,
      seed: content.seed,
    });
    const runId = started.redesign.run.id;
    this.logger.log(
      JSON.stringify({
        event: 'workspace.generation',
        project_id: projectId,
        run_id: runId,
        compiler_version: compiler.compilerVersion,
        concepts: content.concepts,
        replayed: started.replayed,
      }),
    );
    const run = (await this.runs(projectId, [runId]))[0];
    if (!run) throw new ApiError('NOT_FOUND');
    return { run, replayed: started.replayed };
  }

  /** `POST /workspace/projects/:id/versions/:versionId/keep`: the version id is a concept output id. */
  async keep(actor: UserActor, projectId: string, outputId: string): Promise<WorkspaceProject> {
    await this.assertWorkspaceOn();
    await this.own(actor, projectId);
    const output = await projectOutput(this.db.sql, actor.userId, projectId, outputId);
    if (!output?.file_id) throw new ApiError('NOT_FOUND');
    // ARD 07: the preference memory learns in the same transaction as the keep.
    await this.redesigns.keep(actor, output.run_id, output.file_id, (tx) =>
      rememberKeep(tx, outputId),
    );
    // AI3-12: "chose A over B" pairs, only with the flag and the member's evaluation consent; after
    // the keep has committed and never failing it.
    await this.signals.pairsOnKeep(actor, projectId, outputId);
    return this.payload(actor, await this.own(actor, projectId));
  }

  // ---- references (ARD 08) ----------------------------------------------------------------------

  /** `POST /workspace/projects/:id/references`: 201 with the project. */
  async addReference(
    actor: UserActor,
    projectId: string,
    body: unknown,
  ): Promise<WorkspaceProject> {
    await this.assertWorkspaceOn();
    await this.own(actor, projectId);
    await this.references.add(actor, projectId, body);
    return this.payload(actor, await this.own(actor, projectId));
  }

  /** AI-07: `POST /workspace/projects/:id/references/from-moodboard`: 201 with the project. */
  async addMoodboardReferences(
    actor: UserActor,
    projectId: string,
    body: unknown,
  ): Promise<WorkspaceProject> {
    await this.assertWorkspaceOn();
    await this.own(actor, projectId);
    await this.references.addFromMoodboard(actor, projectId, body);
    return this.payload(actor, await this.own(actor, projectId));
  }

  /** `PATCH /workspace/projects/:id/references/:refId`: 200 with the project. */
  async patchReference(
    actor: UserActor,
    projectId: string,
    refId: string,
    body: unknown,
  ): Promise<WorkspaceProject> {
    await this.assertWorkspaceOn();
    await this.own(actor, projectId);
    await this.references.patch(actor, projectId, refId, body);
    return this.payload(actor, await this.own(actor, projectId));
  }

  /** `DELETE /workspace/projects/:id/references/:refId`: 204. */
  async removeReference(actor: UserActor, projectId: string, refId: string): Promise<void> {
    await this.assertWorkspaceOn();
    await this.own(actor, projectId);
    await this.references.remove(actor, projectId, refId);
  }

  /**
   * ARD 09: `POST /workspace/projects/:id/edits`. 202 `{ edit_id, run_id }`; the same nonce answers
   * the same edit (`replayed`). Flag and owner first (404), then the edits service order.
   */
  async startEdit(
    actor: UserActor,
    projectId: string,
    body: unknown,
  ): Promise<{ edit_id: string; run_id: string; replayed: boolean }> {
    await this.assertWorkspaceOn();
    await this.own(actor, projectId);
    return this.edits.start(actor, projectId, body, { editor: true });
  }

  /** AI-06: `POST /workspace/projects/:id/surface-edits`: one run, one use for each change. */
  async startSurfaceEdits(
    actor: UserActor,
    projectId: string,
    body: unknown,
  ): Promise<SurfaceEditsResponse & { replayed: boolean }> {
    await this.assertWorkspaceOn();
    await this.own(actor, projectId);
    return this.surfaceEdits.start(actor, projectId, body);
  }

  /** ARD 09: `POST /workspace/projects/:id/segments`. Labels default to the room reading's. */
  async startSegments(
    actor: UserActor,
    projectId: string,
    body: unknown,
  ): Promise<{ run_id: string; replayed: boolean }> {
    await this.assertWorkspaceOn();
    const row = await this.own(actor, projectId);
    return this.edits.startSegments(actor, projectId, body, async () => {
      const reading = await this.readingOf(actor, row).catch(() => null);
      return segmentLabels(reading?.v3 ?? null);
    });
  }

  /**
   * ARD 10: `POST /workspace/projects/:id/turns`. Flag and owner first (404), then the turn service.
   * The generation and the settings save reuse this service's own `generate` and `update`, so a chat
   * turn and a button press make the same rows.
   */
  async createTurn(
    actor: UserActor,
    projectId: string,
    body: unknown,
  ): Promise<{ response: CreateTurnResponse; replayed: boolean }> {
    await this.assertWorkspaceOn();
    const row = await this.own(actor, projectId);
    return this.turns.create(actor, body, await this.turnHooks(actor, row));
  }

  /**
   * AI-08: `POST /workspace/projects/:id/turns/:turnId/confirm`. Flag and owner first (404), then
   * the turn service queues the proposal through the same `generate` and edit paths as a button.
   */
  async confirmTurn(
    actor: UserActor,
    projectId: string,
    turnId: string,
    body: unknown,
  ): Promise<{ response: TurnDecisionResponse; replayed: boolean }> {
    await this.assertWorkspaceOn();
    const row = await this.own(actor, projectId);
    return this.turns.confirm(actor, turnId, body, await this.turnHooks(actor, row));
  }

  /** AI-08: `POST /workspace/projects/:id/turns/:turnId/cancel`. Flag and owner first (404). */
  async cancelTurn(
    actor: UserActor,
    projectId: string,
    turnId: string,
  ): Promise<TurnDecisionResponse> {
    await this.assertWorkspaceOn();
    const row = await this.own(actor, projectId);
    return this.turns.cancel(row.id, turnId);
  }

  /** The project and the paths a chat turn (or its confirm) runs through. */
  private async turnHooks(actor: UserActor, row: ProjectRow) {
    const projectId = row.id;
    const [timeline, limits] = await Promise.all([
      this.versions.listFor(actor.userId, row.id),
      this.limits(),
    ]);
    return {
      project: {
        id: row.id,
        currentVersionId: row.current_version_id,
        sourceFileId: row.source_file_id,
        settings: this.draft(row),
        versions: timeline.items,
        maxConcepts: limits.max_concepts,
      },
      reading: () => this.readingOf(actor, row),
      generate: async (request, opts) => {
        const { run } = await this.generate(actor, projectId, request, opts);
        return { runId: run.run_id };
      },
      saveSettings: async (settings) => {
        await this.update(actor, projectId, { settings });
      },
      styleId: async (slugOrId) => {
        const [s] = await this.db.sql<{ id: string }[]>`
          SELECT id FROM styles
           WHERE (slug::text = ${slugOrId.toLowerCase()} OR id::text = ${slugOrId})
             AND ((spec IS NOT NULL AND status <> 'inactive') OR status = 'active')
           LIMIT 1`;
        return s?.id ?? null;
      },
    } satisfies TurnHooks;
  }

  /**
   * ARD 11: `POST /workspace/projects/:id/scene`. Flag `ai_workspace_scene` (with `ai_workspace` and
   * `design_canvas`) and owner first (404), then `WorkspaceSceneService.create`. No AI call.
   */
  async createScene(
    actor: UserActor,
    projectId: string,
    body: unknown,
  ): Promise<ApproximateSceneResult> {
    await this.assertWorkspaceOn();
    await this.scenes.assertOn();
    const row = await this.own(actor, projectId);
    return this.scenes.create(actor, row.id, body, () => this.readingOf(actor, row));
  }

  /** AI-08: `POST /workspace/projects/:id/turns/preview`. 404 like the turns route; calls no model. */
  async previewTurn(actor: UserActor, projectId: string, body: unknown): Promise<TurnPlanPreview> {
    await this.assertWorkspaceOn();
    await this.features.assertOn('ai_workspace_chat');
    const row = await this.own(actor, projectId);
    const timeline = await this.versions.listFor(actor.userId, row.id);
    return this.turns.preview(
      row.id,
      row.current_version_id,
      timeline.items.map((v) => v.id),
      body,
    );
  }

  /** ARD 10: `GET /workspace/projects/:id/turns`. */
  /**
   * AIA-5: the design details of one concept, built from what the run stored (the spec direction,
   * the style library, the room reading and the chat keep list). No AI call, no price. 404 for a
   * concept that is not in this member's project, or while the workspace is off.
   */
  async conceptReport(
    actor: UserActor,
    projectId: string,
    outputId: string,
  ): Promise<ConceptDesignReport> {
    await this.assertWorkspaceOn();
    await this.own(actor, projectId);
    const [row] = await this.db.sql<
      {
        concept_label: string | null;
        variant_index: number;
        params: unknown;
        spec: unknown;
        compiler_version: string | null;
      }[]
    >`
      SELECT o.concept_label, o.variant_index, a.params, s.spec, s.compiler_version
        FROM ai_run_outputs o
        JOIN room_redesigns r ON r.run_id = o.run_id
        JOIN ai_runs a ON a.id = o.run_id AND a.deleted_at IS NULL
        LEFT JOIN workspace_specs s ON s.id = a.spec_id
       WHERE o.id = ${outputId} AND r.project_id = ${projectId} AND r.user_id = ${actor.userId}
         AND ${this.db.sql.unsafe(OUTPUT_NOT_DELETED)}`;
    if (!row) throw new ApiError('NOT_FOUND');
    const parsed = GenerationSpec.safeParse(json(row.spec));
    const spec = parsed.success ? parsed.data : null;
    const index = Number(row.variant_index) || 0;
    const directions = spec?.directions ?? [];
    const direction = directions.find((d) => d.index === index + 1) ?? directions[index];
    const params = json<Record<string, unknown>>(row.params) ?? {};
    return buildDesignReport({
      outputId,
      conceptLabel: row.concept_label,
      spec,
      index,
      style: styleSpec(direction?.style_slug ?? spec?.style_slug ?? null),
      reading: await this.specReading(actor, spec?.reading_run_id ?? null),
      keepList: Array.isArray(params.keep_list) ? params.keep_list : [],
      locks: Array.isArray(params.locks) ? params.locks : [],
      compilerVersion: Number(row.compiler_version) || null,
    });
  }

  /** AIA-5: the member's own v3 reading a spec was made with (their corrections applied), or null. */
  private async specReading(
    actor: UserActor,
    readingRunId: string | null,
  ): Promise<RoomReadingV3 | null> {
    if (!readingRunId) return null;
    const [r] = await this.db.sql<{ analysis: unknown; user_edits: unknown }[]>`
      SELECT f.analysis, f.user_edits FROM room_findings f JOIN ai_runs r ON r.id = f.run_id
       WHERE f.run_id = ${readingRunId} AND r.user_id = ${actor.userId} AND r.deleted_at IS NULL`;
    if (!r) return null;
    const v3 = RoomReadingV3.safeParse(json(r.analysis));
    if (!v3.success) return null;
    const edits = RoomReadingV3Edits.safeParse(
      (json<Record<string, unknown>>(r.user_edits) ?? {}).v3 ?? {},
    );
    return applyReadingEdits(v3.data, edits.success ? edits.data : undefined);
  }

  async listTurns(actor: UserActor, projectId: string, query: unknown): Promise<WorkspaceTurnList> {
    await this.assertWorkspaceOn();
    await this.own(actor, projectId);
    return this.turns.page(projectId, query);
  }

  // ---- AI3-06: What Tatva remembers ---------------------------------------------------------------

  /** 404 unless `ai_workspace` and `ai_project_chat` are on and the project is this member's. */
  private async memoryProject(actor: UserActor, projectId: string): Promise<ProjectRow> {
    await this.assertWorkspaceOn();
    await this.features.assertOn('ai_project_chat');
    return this.own(actor, projectId);
  }

  async listMemory(actor: UserActor, projectId: string): Promise<ProjectMemoryList> {
    const row = await this.memoryProject(actor, projectId);
    return { items: await listMemory(this.db.sql, row.id) };
  }

  /**
   * The member adds a line themselves, so it is approved. 400 `VALIDATION_FAILED` when the words are
   * empty after the personal-data strip or try to steer Tatva AI; 409 `LIMIT_REACHED` when the project
   * already keeps `PROJECT_MEMORY_MAX` lines.
   */
  async addMemory(actor: UserActor, projectId: string, body: unknown): Promise<ProjectMemoryItem> {
    const row = await this.memoryProject(actor, projectId);
    const req = parseBody(CreateProjectMemoryRequest, body);
    const text = cleanMemoryText(req.text);
    if (!text)
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.text', rule: 'not_allowed' }],
      });
    const saved = await addMemory(this.db.sql, {
      projectId: row.id,
      userId: actor.userId,
      kind: req.kind,
      text,
      sourceTurnId: null,
      approved: true,
    });
    if (saved === 'full') throw new ApiError('LIMIT_REACHED', { reason: 'memory_full' });
    return saved;
  }

  /** Removes one line; 404 for a line that is not this project's or was already removed. */
  async removeMemory(actor: UserActor, projectId: string, memoryId: string): Promise<void> {
    const row = await this.memoryProject(actor, projectId);
    if (!(await removeMemory(this.db.sql, row.id, memoryId))) throw new ApiError('NOT_FOUND');
  }

  // ---- helpers ---------------------------------------------------------------------------------

  private async limits(): Promise<WorkspaceLimits> {
    const stored = await this.settings.getOptional(
      SETTING.aiWorkspace.key,
      SETTING.aiWorkspace.schema,
    );
    return {
      max_concepts: stored?.max_concepts ?? WORKSPACE_MAX_CONCEPTS,
      prompt_max_chars: stored?.prompt_max_chars ?? WORKSPACE_PROMPT_MAX,
      max_references: stored?.max_references ?? WORKSPACE_MAX_REFERENCES,
      edit_feather_px: stored?.edit_feather_px ?? 8,
    };
  }

  /** The stored limits (`ai.workspace`) on top of the contract's own. */
  private async checkDraft(settings: WorkspaceSettings, concepts: number | undefined) {
    const limits = await this.limits();
    const issues: { path: string; rule: string; max: number }[] = [];
    if (concepts !== undefined && concepts > limits.max_concepts) {
      issues.push({ path: '$.concepts', rule: 'max_concepts', max: limits.max_concepts });
    }
    if ((settings.prompt ?? '').length > limits.prompt_max_chars) {
      issues.push({ path: '$.settings.prompt', rule: 'too_long', max: limits.prompt_max_chars });
    }
    if ((settings.references ?? []).length > limits.max_references) {
      issues.push({ path: '$.settings.references', rule: 'too_many', max: limits.max_references });
    }
    if (issues.length > 0) throw new ApiError('VALIDATION_FAILED', { issues });
  }

  /**
   * AHS-P06.1: the draft without `room_state` while `features.ahs_photo_tools` is off, so a client
   * that sends it early changes nothing (turning the switch off is a clean rollback, and installed
   * phones that parse the project strictly never see the field while it is off).
   */
  private async photoToolSettings(settings: WorkspaceSettings): Promise<WorkspaceSettings> {
    // AHS-P06.5 part 2: the redesign tool and the base kind follow the same rule.
    if (
      settings.room_state === undefined &&
      settings.photo_tool === undefined &&
      settings.base_kind === undefined &&
      settings.photo_flow === undefined &&
      settings.job === undefined &&
      settings.keep_furniture === undefined
    )
      return settings;
    if (!(await this.features.isOn('ahs_photo_tools'))) return withoutPhotoTools(settings);
    if (await this.features.isOn('mvx_ai_modes')) return settings;
    return withoutJob(settings);
  }

  /**
   * AI-04: whether the job fields are answered: both switches on, and a client that says it reads
   * them (`ai_jobs`). Installed builds parse a project, a run and a reading strictly. What may be
   * stored and sent to the model depends on the switches alone (`photoToolSettings`).
   */
  private async answersJobs(): Promise<boolean> {
    return (
      clientHasFeature(CLIENT_FEATURE.aiJobs) &&
      (await this.features.isOn('mvx_ai_modes')) &&
      (await this.features.isOn('ahs_photo_tools'))
    );
  }

  /** Replaces the draft whole; the project's room type follows the draft's (nearest stored value). */
  private async saveDraft(
    tx: TransactionSql,
    projectId: string,
    settings: WorkspaceSettings,
  ): Promise<void> {
    // ARD 05: the server-owned reading link survives the whole-draft replace. ARD 07: so do the
    // learned preferences, unless this draft carries them (an explicit edit or Clear).
    const keepPrefs = settings.preferences === undefined;
    await tx`
      UPDATE design_projects
         SET workspace_settings = ${JSON.stringify(settings)}::jsonb
               || jsonb_strip_nulls(jsonb_build_object('reading_run_id', workspace_settings->'reading_run_id'))
               || jsonb_strip_nulls(jsonb_build_object(
                    'budget_band', workspace_settings->'budget_band',
                    'wall_facing', workspace_settings->'wall_facing',
                    ${LOCKS_KEY}::text, workspace_settings->${LOCKS_KEY}::text))
               || CASE WHEN ${keepPrefs}::boolean AND workspace_settings ? 'preferences'
                       THEN jsonb_build_object('preferences', workspace_settings->'preferences')
                       ELSE '{}'::jsonb END,
             updated_at = now()
       WHERE id = ${projectId}`;
    if (settings.room_type && settings.room_type !== 'auto') {
      await tx`
        UPDATE design_projects SET room_type = ${toRoomType(settings.room_type)}::room_type
         WHERE id = ${projectId}`;
    }
  }

  private draft(row: ProjectRow): WorkspaceSettings {
    // ARD 05: `reading_run_id` is the server-owned reading link, never part of the draft. RR-8: so
    // are the room options (budget band, wall direction).
    // T2: so are the element locks.
    const {
      reading_run_id: _link,
      [LOCKS_KEY]: _locks,
      ...rest
    } = json<Record<string, unknown>>(row.workspace_settings) ?? {};
    const stored = Object.fromEntries(
      Object.entries(rest).filter(([k]) => !(ROOM_OPTION_KEYS as readonly string[]).includes(k)),
    );
    const parsed = WorkspaceSettings.safeParse(stored);
    return parsed.success ? parsed.data : {};
  }

  private summary(row: ProjectRow): WorkspaceProjectSummary {
    const stored = storedRoomType(row.room_type) ?? 'other';
    return {
      id: row.id,
      title: row.title,
      room_type: this.draft(row).room_type ?? fromRoomType(stored),
      thumbnail_file_id: row.thumbnail_file_id,
      current_version_id: row.current_version_id,
      updated_at: iso(row.updated_at),
      last_opened_at: isoOrNull(row.last_opened_at),
      active_run: row.active_run,
    };
  }

  /** Whether the image adapter on the `room_redesign` route applies a seed (03B features). */
  private async seedSupported(): Promise<boolean> {
    try {
      const [routes, providers] = await Promise.all([
        this.settings.get(SETTING.aiRoutes.key, SETTING.aiRoutes.schema),
        this.settings.get(SETTING.aiProviders.key, SETTING.aiProviders.schema),
      ]);
      return this.registry.resolve('room_redesign', routes, providers).primary.features.seed;
    } catch {
      return false;
    }
  }

  private async runs(projectId: string, only?: string[]): Promise<WorkspaceRun[]> {
    const rows = (await projectRuns(this.db.sql, projectId)).filter(
      (r) => !only || only.includes(r.id),
    );
    const outputs = await runOutputs(
      this.db.sql,
      rows.map((r) => r.id),
    );
    const seedSupported = rows.some((r) => r.seed !== null) ? await this.seedSupported() : false;
    // AI-04: each run states its own job, from its stored spec (never from today's settings).
    const jobsOn = await this.answersJobs();
    const saysCopied = await this.references.answersSources();
    return rows.map((r) => {
      const progress = json<Record<string, unknown>>(r.progress) ?? {};
      const output = json<Record<string, unknown>>(r.output) ?? {};
      const mine = outputs.filter((o) => o.run_id === r.id);
      const status = AiRunStatus.parse(r.status);
      const stage = AiStage.safeParse(progress.stage);
      const seed = r.seed === null ? null : Number(r.seed);
      const notes = Array.isArray(output.notes) ? (output.notes as unknown[]) : [];
      const code = AiRunErrorCode.safeParse(gateErrorCode(r.error_code));
      const whole = (v: unknown) => (Number.isInteger(v) && Number(v) >= 1 ? Number(v) : null);
      // ARD 06: the spec's directions give each concept its "why" lines and palette.
      const params = json<Record<string, unknown>>(r.params) ?? {};
      const spec = GenerationSpec.safeParse(json(r.spec));
      const directions = spec.success ? spec.data.directions : [];
      const briefSource = spec.success
        ? (spec.data.source ?? null)
        : params.brief_source === 'brief' || params.brief_source === 'controls'
          ? params.brief_source
          : null;
      return {
        run_id: r.id,
        ...(jobsOn && spec.success && spec.data.job && !spec.data.photo_pass
          ? { job: spec.data.job }
          : {}),
        status,
        stage: workspaceRunStage(status, stage.success ? stage.data : undefined, mine.length),
        concept: whole(progress.concept),
        of: whole(progress.of),
        error_code: code.success ? code.data : null,
        use_returned: progress.use_returned === true,
        concepts: mine.map((o) => {
          const d = directions[Number(o.variant_index)];
          const stored = json(o.checks);
          const checks = ConceptChecks.safeParse(withoutQuality(stored));
          // ARD 13 (D-ARD-20): checking shows the image with "being checked"; held hides it.
          const review = aiOutputReview(o.file_purpose, o.file_moderation);
          return {
            output_id: o.id,
            file_id: review === 'held' ? null : o.file_id,
            concept_label: o.concept_label,
            kept: o.kept,
            version_id: o.version_id,
            // ARD 07: 06 strings read as cited lines (`direction`).
            why: toExplanationLines(d?.why).slice(0, 4),
            style_slug: d?.style_slug ?? (spec.success ? (spec.data.style_slug ?? null) : null),
            palette: (d?.palette ?? []).slice(0, 6),
            preservation: spec.success ? spec.data.preservation : null,
            checks: checks.success ? { ...checks.data, ...gateConcept(stored) } : null,
            ...(review ? { review } : {}),
          };
        }),
        spec_id: r.spec_id,
        seed,
        seed_applied:
          seed === null
            ? null
            : notes.includes('seed_unsupported')
              ? false
              : mine.some((o) => o.seed_used !== null)
                ? true
                : seedSupported,
        brief_source: briefSource,
        description_dropped: params.description_dropped === true,
        references_as_words: Math.min(
          WORKSPACE_MAX_REFERENCES,
          Math.max(0, Number(params.references_as_words ?? 0) || 0),
        ),
        ...(saysCopied && notes.includes('copied_reference')
          ? { copied_reference: true as const }
          : {}),
        ...gateWorkspaceRun(progress, output),
        created_at: iso(r.created_at),
      };
    });
  }

  private async uses(actor: UserActor): Promise<WorkspaceUses> {
    const [status, limits] = await Promise.all([
      this.gateway.capabilityStatus(actor, 'room_redesign'),
      this.settings.getOptional(SETTING.aiLimits.key, SETTING.aiLimits.schema),
    ]);
    const limit = limits?.room_redesign;
    if (!limit || status.remaining === undefined) return {};
    return {
      remaining: status.remaining,
      limit: limit.count,
      ...(status.reset_at ? { reset_at: status.reset_at } : {}),
      period_days: limit.period_days,
    };
  }

  private async payload(actor: UserActor, row: ProjectRow): Promise<WorkspaceProject> {
    const readingP = this.readingOf(actor, row);
    const [
      timeline,
      meta,
      sources,
      runs,
      references,
      turns,
      uses,
      limits,
      seedSupported,
      reading,
      assist,
      vastu,
      referencesState,
      editsState,
      edits,
      editUses,
      segments,
      chatState,
      sceneState,
      jobsOn,
    ] = await Promise.all([
      this.versions.listFor(actor.userId, row.id),
      // G-12 gap: the history line rides only with the Studio switch (the phone's strict schema).
      // AI-08: also with the results switch, for a client that says it reads it (`ai_results`).
      this.features
        .isOn('studio_workspace_v2')
        .then(
          async (on) =>
            on ||
            (clientHasFeature(CLIENT_FEATURE.aiResults) &&
              (await this.features.isOn('mvx_ai_results'))),
        )
        .then((on) => (on ? versionMeta(this.db.sql, row.id) : null)),
      // AHS-P06.4: where each picture came from and whether it is out of date, only with the photo
      // tools switch (installed phone apps read the project strictly).
      this.features
        .isOn('ahs_photo_tools')
        .then((on) => (on ? versionSources(this.db.sql, row.id, actor.userId) : null)),
      this.runs(row.id),
      this.references.list(row.id),
      this.turns.list(row.id),
      this.uses(actor),
      this.limits(),
      this.seedSupported(),
      readingP,
      this.gateway
        .capabilityStatus(actor, 'design_spec')
        .then((s) => s.enabled)
        .catch(() => false),
      readingP.then((r) => this.vastu(row, r)),
      this.references.state(actor),
      this.edits.state(actor),
      this.edits.list(row.id),
      this.edits.uses(actor),
      this.edits.segments(actor, row.current_version_id),
      this.turns.state(actor),
      this.scenes.state(),
      this.answersJobs(),
    ]);
    const withReferenceSource = await this.references.answersSources();
    const sceneProjects = sceneState === 'on' ? await this.scenes.list(actor.userId, row.id) : [];
    const versions = meta ? withMeta(timeline.items, meta) : timeline.items;
    return {
      ...this.summary(row),
      // AI-04: stored job fields are not answered while off (older apps read this strictly).
      settings: jobsOn ? this.draft(row) : withoutJob(this.draft(row)),
      source_photo_set_id: row.source_photo_set_id,
      source_file_id: row.source_file_id,
      versions: sources ? withSource(versions, sources) : versions,
      runs,
      references:
        referencesState === 'off'
          ? []
          : references.map((r) => toWorkspaceReference(r, withReferenceSource)),
      turns: chatState === 'off' ? [] : turns,
      uses,
      limits,
      seed_supported: seedSupported,
      reading,
      prompt_assist: assist,
      vastu,
      references_state: referencesState,
      edits_state: editsState,
      edits: editsState === 'off' ? [] : edits,
      edit_uses: editUses,
      segments,
      chat_state: chatState,
      scene_state: sceneState,
      scene_projects: sceneProjects,
      ...(clientHasFeature(CLIENT_FEATURE.designProject)
        ? { home_project_id: await filedIn(this.db.sql, row) }
        : {}),
    };
  }

  /**
   * ARD 07 (task 13): the Vastu panel, only when the draft says `vastu: 'on'`. AIA-6: with room type
   * Auto, the room comes from the project's own finished reading (any source, the member's
   * corrections applied, a bed or cot confirming a weak bedroom guess), then the saved room's
   * reading, then the project's stored room type. Before, only a saved room's reading counted, so
   * a project read from its own photo had no room here.
   */
  private async vastu(
    row: ProjectRow,
    reading: WorkspaceReading | null,
  ): Promise<WorkspaceVastu | null> {
    const draft = this.draft(row);
    if (draft.vastu !== 'on') return null;
    const roomType = draft.room_type ?? 'auto';
    return vastuPanel(roomType, roomType === 'auto' ? await this.roomGuess(row, reading) : null);
  }

  /**
   * The room an Auto room type stands for: the project's own finished reading (any source, the
   * member's corrections applied, a bed or cot confirming a weak bedroom guess), then the saved
   * room's reading, then the project's stored room type. Null when none says.
   */
  private async roomGuess(
    row: ProjectRow,
    reading: WorkspaceReading | null,
  ): Promise<RoomType | null> {
    const kind = readingRoomKind(readingWithEdits(reading));
    const guess =
      (kind && kind.kind !== 'office' ? kind.kind : null) ??
      storedRoomType(
        row.source_photo_set_id
          ? await readingRoomType(this.db.sql, row.source_photo_set_id)
          : null,
      ) ??
      storedRoomType(row.room_type);
    return guess === 'other' ? null : guess;
  }

  // ---- RR-8: room options (budget band, wall direction, Vastu for that wall) ----------------------

  /** `GET /workspace/projects/:id/room-options`. */
  async roomOptions(actor: UserActor, projectId: string): Promise<WorkspaceRoomOptions> {
    await this.assertWorkspaceOn();
    return this.roomOptionsOf(actor, await this.own(actor, projectId));
  }

  /** `PATCH /workspace/projects/:id/room-options`: set or clear the band or the wall direction. */
  async updateRoomOptions(
    actor: UserActor,
    projectId: string,
    rawBody: unknown,
  ): Promise<WorkspaceRoomOptions> {
    await this.assertWorkspaceOn();
    await this.own(actor, projectId);
    const body = parseBody(UpdateWorkspaceRoomOptions, rawBody);
    await this.db.sql.begin((tx) => this.saveRoomOptions(tx, projectId, body));
    return this.roomOptionsOf(actor, await this.own(actor, projectId));
  }

  /** Merges the given options into `workspace_settings` (null clears one); the draft is untouched. */
  private async saveRoomOptions(
    tx: TransactionSql,
    projectId: string,
    o: { budget_band?: string | null; wall_facing?: string | null },
  ): Promise<void> {
    for (const key of ROOM_OPTION_KEYS) {
      const value = o[key];
      if (value === undefined) continue;
      await tx`
        UPDATE design_projects
           SET workspace_settings = CASE WHEN ${value}::text IS NULL
                 THEN coalesce(workspace_settings, '{}'::jsonb) - ${key}::text
                 ELSE coalesce(workspace_settings, '{}'::jsonb) || jsonb_build_object(${key}::text, ${value}::text)
               END,
               updated_at = now()
         WHERE id = ${projectId}`;
    }
  }

  private async roomOptionsOf(actor: UserActor, row: ProjectRow): Promise<WorkspaceRoomOptions> {
    const stored = storedRoomOptions(json(row.workspace_settings));
    const draft = this.draft(row);
    let vastu: WorkspaceRoomOptions['vastu'] = null;
    if (draft.vastu === 'on') {
      const roomType = draft.room_type ?? 'auto';
      const guess =
        roomType === 'auto'
          ? await this.roomGuess(row, await this.readingOf(actor, row).catch(() => null))
          : null;
      vastu = wallGuidance(roomType, guess, stored.wall_facing);
    }
    return { budget_band: stored.budget_band, wall_facing: stored.wall_facing, vastu };
  }

  // ---- T2: lock elements of a chosen design --------------------------------------------------

  /** `GET /workspace/projects/:id/locks`: the stored locks (none until the member sets some). */
  async locks(actor: UserActor, projectId: string): Promise<WorkspaceLocks> {
    await this.assertWorkspaceOn();
    return this.locksOf(await this.own(actor, projectId));
  }

  /**
   * `PUT /workspace/projects/:id/locks`: replaces the list (empty clears). Every lock names one
   * generated version of this project (400 `one_source_version`, 400 `not_generated` for the
   * original photo or a held picture, 404 for a version outside the project). The draft and every
   * payload installed phones parse are untouched.
   */
  async updateLocks(
    actor: UserActor,
    projectId: string,
    rawBody: unknown,
  ): Promise<WorkspaceLocks> {
    await this.assertWorkspaceOn();
    await this.own(actor, projectId);
    const body = parseBody(UpdateWorkspaceLocks, rawBody);
    const locks = dedupeLocks(body.locks);
    const sources = [...new Set(locks.map((l) => l.source_version_id))];
    if (sources.length > 1)
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.locks', rule: 'one_source_version' }],
      });
    if (sources[0]) await this.generatedVersion(projectId, sources[0]);
    const value = locks.length
      ? { source_version_id: sources[0], locks, updated_at: new Date().toISOString() }
      : null;
    await this.db.sql`
      UPDATE design_projects
         SET workspace_settings = CASE WHEN ${value === null}::boolean
               THEN coalesce(workspace_settings, '{}'::jsonb) - ${LOCKS_KEY}::text
               ELSE coalesce(workspace_settings, '{}'::jsonb)
                    || jsonb_build_object(${LOCKS_KEY}::text, ${JSON.stringify(value)}::jsonb)
             END,
             updated_at = now()
       WHERE id = ${projectId} AND owner_user_id = ${actor.userId}`;
    return this.locksOf(await this.own(actor, projectId));
  }

  /**
   * `POST /workspace/projects/:id/locks/generations`: as `generate`, from the locked version's
   * picture with the locks stated (compiler 12). 400 `no_locks` with none stored; 503
   * `AI_DISABLED` (`not_set_up`) while `room_redesign c12` is not the active row.
   */
  generateWithLocks(
    actor: UserActor,
    projectId: string,
    rawBody: unknown,
    key?: string,
  ): Promise<{ run: WorkspaceRun; replayed: boolean }> {
    return this.generate(actor, projectId, rawBody, { locked: true, key });
  }

  private async locksOf(row: ProjectRow): Promise<WorkspaceLocks> {
    const stored = storedLocks(json(row.workspace_settings));
    const compiler = workspaceCompiler(await this.gateway.promptVersion('room_redesign'));
    return {
      ...stored,
      regenerate_available: compiler.compilerVersion >= WORKSPACE_COMPILER_VERSION_V12,
    };
  }

  /** A version of this project made with AI whose picture can be a base (not held or deleted). */
  private async generatedVersion(
    projectId: string,
    versionId: string,
  ): Promise<{ id: string; file_id: string }> {
    const [v] = await this.db.sql<
      { id: string; file_id: string; made_with_ai: boolean; held: boolean }[]
    >`
      SELECT v.id, v.file_id, v.made_with_ai,
             coalesce(f.moderation_status::text IN ('flagged', 'removed'), false) AS held
        FROM redesign_versions v JOIN files f ON f.id = v.file_id AND f.deleted_at IS NULL
       WHERE v.id = ${versionId} AND v.project_id = ${projectId} AND v.deleted_at IS NULL`;
    if (!v) throw new ApiError('NOT_FOUND');
    if (!v.made_with_ai || v.held)
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.locks', rule: 'not_generated' }],
      });
    return { id: v.id, file_id: v.file_id };
  }

  /**
   * AHS-P06.6: the flow and pass of the generation that made a version of this project (from its
   * stored spec), or null when the version has no spec (an upload, an edit, an older run).
   */
  private async passOfVersion(
    projectId: string,
    versionId: string,
  ): Promise<{ flow: string | null; pass: string | null } | null> {
    const [row] = await this.db.sql<{ flow: string | null; pass: string | null }[]>`
      SELECT s.spec ->> 'photo_flow' AS flow, s.spec ->> 'photo_pass' AS pass
        FROM redesign_versions v
        LEFT JOIN ai_runs r ON r.id = v.run_id
        JOIN workspace_specs s ON s.id = coalesce(v.spec_id, r.spec_id)
       WHERE v.id = ${versionId} AND v.project_id = ${projectId}`;
    return row ?? null;
  }

  /** The stored locks with their version's picture, for a locked regenerate (400 `no_locks`). */
  private async lockBase(
    row: ProjectRow,
  ): Promise<{ elements: string[]; versionId: string; fileId: string }> {
    const stored = storedLocks(json(row.workspace_settings));
    if (!stored.source_version_id || stored.locks.length === 0)
      throw new ApiError('VALIDATION_FAILED', { issues: [{ path: '$.locks', rule: 'no_locks' }] });
    const v = await this.generatedVersion(row.id, stored.source_version_id);
    return { elements: stored.locks.map((l) => l.element), versionId: v.id, fileId: v.file_id };
  }

  // ---- RR-7: similar real products for a concept ---------------------------------------------

  /**
   * `GET /workspace/projects/:id/concepts/:outputId/products`. 404 for a concept outside this
   * member's project; an empty list when nothing real matches or matching is off.
   */
  async conceptSimilarProducts(
    actor: UserActor,
    projectId: string,
    outputId: string,
  ): Promise<ConceptSimilarProducts> {
    await this.assertWorkspaceOn();
    const input = await this.conceptMatchInput(actor, projectId, outputId);
    const products = await this.conceptProducts.similar(input);
    return { output_id: outputId, products, price_display: 'not_shown' };
  }

  /**
   * AI-09: `GET /workspace/projects/:id/concepts/:outputId/shop-the-look`. 404 while `mvx_ai_shop_look`
   * or `ai_workspace` is off or for a concept that is not this member's. No model call, no price.
   */
  async shopTheLook(
    actor: UserActor,
    projectId: string,
    outputId: string,
    rawCategory: unknown,
  ): Promise<ShopTheLook> {
    await this.assertWorkspaceOn();
    await this.features.assertOn('mvx_ai_shop_look');
    const category =
      rawCategory === undefined || rawCategory === ''
        ? null
        : CatalogueCategory.safeParse(rawCategory);
    if (category && !category.success) throw new ApiError('VALIDATION_FAILED');
    const input = await this.conceptMatchInput(actor, projectId, outputId);
    const { matching, items } = await this.conceptProducts.shopItems(
      input,
      category ? category.data : null,
    );
    await this.shop.logShown(projectId, outputId, items);
    return { output_id: outputId, matching, items, price_display: 'not_shown' };
  }

  /** AI-09: the "tell me when makers list more" choice; 404 while the switch is off. */
  async shopPreferences(actor: UserActor, rawBody?: unknown): Promise<ShopPreferences> {
    await this.assertWorkspaceOn();
    await this.features.assertOn('mvx_ai_shop_look');
    if (rawBody === undefined) return this.shop.preferences(actor.userId);
    const body = ShopPreferences.safeParse(rawBody);
    if (!body.success) throw new ApiError('VALIDATION_FAILED');
    return this.shop.savePreferences(actor.userId, body.data);
  }

  /** The concept's room, direction and style, read from what the run stored (404 for another's). */
  private async conceptMatchInput(
    actor: UserActor,
    projectId: string,
    outputId: string,
  ): Promise<{
    room: RoomType | null;
    direction: ConceptDirection | null;
    styleSlug: string | null;
  }> {
    const row = await this.own(actor, projectId);
    const [o] = await this.db.sql<{ variant_index: number; spec: unknown }[]>`
      SELECT o.variant_index, s.spec
        FROM ai_run_outputs o
        JOIN room_redesigns r ON r.run_id = o.run_id
        JOIN ai_runs a ON a.id = o.run_id AND a.deleted_at IS NULL
        LEFT JOIN workspace_specs s ON s.id = a.spec_id
       WHERE o.id = ${outputId} AND r.project_id = ${projectId} AND r.user_id = ${actor.userId}
         AND ${this.db.sql.unsafe(OUTPUT_NOT_DELETED)}`;
    if (!o) throw new ApiError('NOT_FOUND');
    const parsed = GenerationSpec.safeParse(json(o.spec));
    const spec = parsed.success ? parsed.data : null;
    const index = Number(o.variant_index) || 0;
    const directions = spec?.directions ?? [];
    const direction = directions.find((d) => d.index === index + 1) ?? directions[index] ?? null;
    const roomType = spec?.room_type ?? this.draft(row).room_type ?? 'auto';
    const room =
      roomType === 'auto'
        ? await this.roomGuess(row, await this.readingOf(actor, row).catch(() => null))
        : toRoomType(roomType);
    return { room, direction, styleSlug: spec?.style_slug ?? null };
  }

  /**
   * ARD 06 (21b): `POST /workspace/projects/:id/prompt-assist`, the describe box "Improve". Order:
   * flag (404), owner (404), body (400), then the inline `design_spec` step (not a use).
   */
  async promptAssist(
    actor: UserActor,
    projectId: string,
    rawBody: unknown,
  ): Promise<PromptAssistResponse> {
    await this.assertWorkspaceOn();
    await this.own(actor, projectId);
    const body = parseBody(PromptAssistRequest, rawBody);
    const limits = await this.limits();
    if (body.prompt.length > limits.prompt_max_chars) {
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.prompt', rule: 'too_long', max: limits.prompt_max_chars }],
      });
    }
    return this.assist.improve(actor, projectId, body.prompt, limits.prompt_max_chars);
  }

  // ---- room reading (ARD 05) -------------------------------------------------------------------

  /** The project's reading link: `workspace_settings.reading_run_id`, else the saved room's reading. */
  private async readingRunId(row: ProjectRow): Promise<string | null> {
    const link = (json<Record<string, unknown>>(row.workspace_settings) ?? {}).reading_run_id;
    if (typeof link === 'string' && /^[0-9a-f-]{36}$/i.test(link)) return link;
    if (!row.source_photo_set_id) return null;
    const [set] = await this.db.sql<{ reading_run_id: string | null }[]>`
      SELECT reading_run_id FROM room_photo_sets
       WHERE id = ${row.source_photo_set_id} AND deleted_at IS NULL`;
    return set?.reading_run_id ?? null;
  }

  private async activeReadingPrompt(): Promise<string | null> {
    const [p] = await this.db.sql<{ version: string }[]>`
      SELECT version FROM ai_prompts WHERE capability = 'room_analysis' AND active LIMIT 1`;
    return p?.version ?? null;
  }

  private async readingRow(actor: UserActor, runId: string): Promise<ReadingRow | undefined> {
    const [r] = await this.db.sql<ReadingRow[]>`
      SELECT r.id, r.status::text AS status, r.prompt_version, r.error_code, r.output, r.progress, r.nonce,
             f.details, f.user_edits, f.provenance, f.analysis, f.analysis_version
        FROM ai_runs r LEFT JOIN room_findings f ON f.run_id = r.id
       WHERE r.id = ${runId} AND r.user_id = ${actor.userId} AND r.deleted_at IS NULL
         AND r.capability = 'room_analysis' AND NOT (r.params @> '{"stage":"intake"}'::jsonb)`;
    return r;
  }

  /**
   * The retry rule (prompt 05 E.18): read again when the last reading failed, the photo was unclear,
   * it was blocked, or it came from an older prompt than the active one. Never while one is active.
   */
  private static canRetry(r: ReadingRow, activePrompt: string | null): boolean {
    if (ACTIVE_READING.has(r.status)) return false;
    if (['failed', 'unclear_photo', 'blocked_policy', 'cancelled'].includes(r.status)) return true;
    return activePrompt !== null && r.prompt_version !== activePrompt;
  }

  private toReading(
    r: ReadingRow,
    activePrompt: string | null,
    /** AI-04: also answer what the room is now (both job switches on). */
    suggest = false,
  ): WorkspaceReading {
    const output = json<Record<string, unknown>>(r.output) ?? {};
    const progress = json<Record<string, unknown>>(r.progress) ?? {};
    const analysis = RoomReadingV3.safeParse(json(r.analysis));
    const v3 = analysis.success ? analysis.data : null;
    const details = RoomFindingDetails.safeParse(json(r.details));
    const edits = RoomReadingV3Edits.safeParse(
      (json<Record<string, unknown>>(r.user_edits) ?? {}).v3 ?? {},
    );
    const provenance = RoomProvenance.safeParse(json(r.provenance));
    const status = AiRunStatus.parse(r.status);
    const code = AiRunErrorCode.safeParse(r.error_code);
    const refusal = ['person', 'document', 'not_a_room'].includes(output.refusal as string)
      ? (output.refusal as WorkspaceReading['refusal'])
      : null;
    const savedEdits = edits.success ? edits.data : {};
    return {
      run_id: r.id,
      status,
      version:
        r.analysis_version === 3 || (r.analysis_version === null && r.prompt_version === 'p3')
          ? 3
          : 2,
      prompt_version: r.prompt_version.slice(0, 40),
      v3,
      findings: details.success ? details.data : null,
      edits: savedEdits,
      // AI-04: from the stored reading alone; it never starts or repeats one.
      ...(suggest && status === 'done' && !refusal
        ? (roomStateSuggestion(v3, savedEdits) ?? {})
        : {}),
      summary: status === 'done' && v3 && !refusal ? summariseRoomReading(v3, savedEdits) : [],
      provenance: provenance.success ? provenance.data : null,
      refusal,
      error_code: code.success ? code.data : null,
      use_returned: progress.use_returned === true,
      can_retry: WorkspaceService.canRetry(r, activePrompt),
    };
  }

  private async readingOf(actor: UserActor, row: ProjectRow): Promise<WorkspaceReading | null> {
    const runId = await this.readingRunId(row);
    if (!runId) return null;
    const [r, active] = await Promise.all([
      this.readingRow(actor, runId),
      this.activeReadingPrompt(),
    ]);
    return r ? this.toReading(r, active, await this.answersJobs()) : null;
  }

  /**
   * `POST /workspace/projects/:id/reading`. Order: flag (404), owner (404), body (400). With a
   * reading already linked: the same nonce answers it again (replayed); otherwise an active one is
   * 409 `AI_RUN_IN_PROGRESS` and a current one that the retry rule does not allow is 409
   * `INVALID_STATE`. A new reading goes through `RoomAnalysisService.createFor` (gateway refusals,
   * quota, the per-capability active-run rule) from the saved room, else the project's photo.
   */
  async startReading(
    actor: UserActor,
    projectId: string,
    rawBody: unknown,
  ): Promise<{ reading: WorkspaceReading; replayed: boolean }> {
    await this.assertWorkspaceOn();
    const row = await this.own(actor, projectId);
    const body = parseBody(StartWorkspaceReading, rawBody);
    const nonce = body.nonce ?? null;
    const activePrompt = await this.activeReadingPrompt();
    const linked = await this.readingRunId(row);
    const last = linked ? await this.readingRow(actor, linked) : undefined;
    if (last) {
      const sameNonce = (last.nonce ?? null) === nonce;
      if (ACTIVE_READING.has(last.status)) {
        if (sameNonce) return { reading: this.toReading(last, activePrompt), replayed: true };
        throw new ApiError('AI_RUN_IN_PROGRESS', {
          reason: 'same_capability',
          capability: 'room_analysis',
        });
      }
      if (!WorkspaceService.canRetry(last, activePrompt)) {
        if (sameNonce) return { reading: this.toReading(last, activePrompt), replayed: true };
        throw new ApiError('INVALID_STATE', { reason: 'reading_current' });
      }
    }
    const acceptWarnings = body.accept_warnings === true;
    const opts = body.nonce ? { nonce: body.nonce } : {};
    let started: { run: { id: string }; replayed: boolean };
    if (row.source_photo_set_id) {
      started = await this.rooms.startReading(actor, row.source_photo_set_id, acceptWarnings, opts);
    } else if (row.source_file_id) {
      started = await this.roomAnalysis.createFor(
        actor,
        [row.source_file_id],
        acceptWarnings,
        opts,
      );
    } else {
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.source_photo_set_id', rule: 'no_photo' }],
      });
    }
    await this.db.sql`
      UPDATE design_projects
         SET workspace_settings = workspace_settings || jsonb_build_object('reading_run_id', ${started.run.id}::text),
             updated_at = now()
       WHERE id = ${projectId}`;
    const r = await this.readingRow(actor, started.run.id);
    if (!r) throw new ApiError('AI_RUN_NOT_FOUND');
    this.logger.log(
      { project_id: projectId, run_id: r.id, replayed: started.replayed },
      'workspace reading',
    );
    return { reading: this.toReading(r, activePrompt), replayed: started.replayed };
  }

  /**
   * `PATCH /workspace/projects/:id/reading`: merges the person's corrections into
   * `room_findings.user_edits.v3`; the model's `analysis` is never written. Added furniture must be
   * active vocabulary. 409 `INVALID_STATE` until a v3 reading is done.
   */
  async editReading(
    actor: UserActor,
    projectId: string,
    rawBody: unknown,
  ): Promise<WorkspaceReading> {
    await this.assertWorkspaceOn();
    const row = await this.own(actor, projectId);
    const body = parseBody(PatchWorkspaceReading, rawBody);
    const runId = await this.readingRunId(row);
    const r = runId ? await this.readingRow(actor, runId) : undefined;
    if (!r) throw new ApiError('NOT_FOUND');
    const analysis = RoomReadingV3.safeParse(json(r.analysis));
    if (r.status !== 'done' || !analysis.success) throw new ApiError('INVALID_STATE');
    const add = body.furniture?.add ?? [];
    if (add.length > 0) {
      const known = await this.db.sql<{ slug: string }[]>`
        SELECT slug::text AS slug FROM tags
         WHERE kind = 'furniture' AND status = 'active' AND slug = ANY (${pgArray(add)}::citext[])`;
      const have = new Set(known.map((k) => k.slug));
      const unknown = [...new Set(add)].filter((s) => !have.has(s));
      if (unknown.length > 0) {
        throw new ApiError('VALIDATION_FAILED', {
          issues: unknown.map((s) => ({ path: '$.furniture.add', rule: 'unknown_tag', value: s })),
        });
      }
    }
    const earlier = RoomReadingV3Edits.safeParse(
      (json<Record<string, unknown>>(r.user_edits) ?? {}).v3 ?? {},
    );
    const next = mergeReadingEdits(
      earlier.success ? earlier.data : {},
      body,
      new Date().toISOString(),
    );
    await this.db.sql`
      UPDATE room_findings
         SET user_edits = coalesce(user_edits, '{}'::jsonb) || jsonb_build_object('v3', ${JSON.stringify(next)}::jsonb),
             updated_at = now()
       WHERE run_id = ${r.id}`;
    const fresh = await this.readingRow(actor, r.id);
    return this.toReading(fresh!, await this.activeReadingPrompt());
  }
}

const ACTIVE_READING = new Set(['queued', 'running', 'partial']);

interface ReadingRow {
  id: string;
  status: string;
  prompt_version: string;
  error_code: string | null;
  output: unknown;
  progress: unknown;
  nonce: string | null;
  details: unknown;
  user_edits: unknown;
  provenance: unknown;
  analysis: unknown;
  analysis_version: number | null;
}

/** Canonical JSON input for the settings hash (keys sorted at every level). */
function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
}
