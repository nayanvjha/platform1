import { Inject, Injectable } from '@nestjs/common';
import {
  AI_SELECTION_LIMIT,
  AI_SELECTION_TYPE_ROOMS,
  AI_SELECTION_UNDO_DAYS,
  CLIENT_FEATURE,
  WHOLE_HOME,
  WORKSPACE_ROOM_TYPE_LABELS,
  WorkspaceRoomType,
  fromRoomType,
  type AiSelection,
  type AiSelectionCreate,
  type AiSelectionList,
  type AiSelectionPatch,
  type AiSelectionRole,
  type AiSelectionRoom,
  type AiSelectionSource,
  type AiSelectionTarget,
  type AiSelectionWrite,
  type ProjectAssetCreate,
  type ProjectRole,
  type RoomType,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { clientHasFeature } from '../../common/request-context';
import { DB } from '../../infra/infra.module';
import { conceptFacts } from '../ai/concept-facts';
import { assertAiOutputReleasable } from '../ai/output-review';
import { versionSeenNumberSql } from '../ai/version-seen-number';
import type { Runner } from '../conversations/conversation-views';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { projectAccess, projectRoleCan } from './project-access';
import { ProjectAssetsService } from './project-assets.service';

const iso = (v: string | Date) => new Date(v).toISOString().replace(/\.\d{3}Z$/, '.000Z');

interface Row {
  id: string;
  asset_id: string;
  role: AiSelectionRole;
  room_key: string | null;
  room_name: string;
  label_key: 'ai_concept' | null;
  title: string | null;
  version_number: number | null;
  run_id: string | null;
  redesign_version_id: string | null;
  note: string | null;
  file_id: string | null;
  available: boolean;
  created_at: string | Date;
  made_at: string | Date | null;
  source_file_id: string | null;
  design_id: string | null;
  design_kind: string | null;
  maker_id: string | null;
  capability: string | null;
}

/** The runs whose pictures open on the pictures screen: made with no room photo. */
const IDEA_RUNS = ['image_generate', 'image_outpaint', 'image_enhance', 'image_upscale'];

/** INT-02 FR-4: where this picture was made. Nothing for a design that is gone, or a product. */
export function selectionSource(
  r: Pick<Row, 'run_id' | 'design_id' | 'design_kind' | 'capability'>,
): AiSelectionSource | null {
  if (r.design_id && r.design_kind === 'workspace') return { kind: 'design', id: r.design_id };
  if (!r.run_id) return null;
  if (r.design_id) return { kind: 'room', id: r.run_id };
  return r.capability && IDEA_RUNS.includes(r.capability) ? { kind: 'idea', id: r.run_id } : null;
}

export interface ChosenRoom {
  id: string;
  /** The project asset behind the picture, so a list of assets need not name it twice. */
  asset_id: string;
  redesign_version_id: string | null;
  room_name: string;
  title: string;
  at: string;
}

interface Room {
  key: string | null;
  name: string;
}

/** A room as the plan stores it. Only what the picker needs; anything else is left alone. */
export interface PlanRoomRow {
  id: string;
  name: string | null;
  type: string | null;
}

/** The rooms to choose from: the plan's own when it has any, else the list of room kinds. */
export function selectionRooms(plan: readonly PlanRoomRow[]): AiSelectionRoom[] {
  const named = plan.filter((r) => /^[A-Za-z0-9_-]{1,64}$/.test(r.id) && r.name?.trim());
  return named.length
    ? named.map((r) => ({ key: `r:${r.id}`, name: r.name!.trim().slice(0, 120) })).slice(0, 300)
    : [...AI_SELECTION_TYPE_ROOMS];
}

/**
 * The room a picture is for when the member did not say: the plan's one room of that kind, else the
 * kind itself, else the whole home. Two bedrooms on the plan are never guessed between.
 */
export function defaultRoom(roomType: string | null, plan: readonly PlanRoomRow[]): Room {
  if (!roomType || roomType === 'other') return { key: null, name: WHOLE_HOME };
  const same = plan.filter((r) => r.type === roomType && r.name?.trim());
  if (same.length === 1 && /^[A-Za-z0-9_-]{1,64}$/.test(same[0]!.id))
    return { key: `r:${same[0]!.id}`, name: same[0]!.name!.trim().slice(0, 120) };
  const kind = WorkspaceRoomType.catch('auto').parse(fromRoomType(roomType as RoomType));
  return kind === 'auto'
    ? { key: null, name: WHOLE_HOME }
    : { key: `t:${kind}`, name: WORKSPACE_ROOM_TYPE_LABELS[kind] };
}

/** The room a key names, or null when the project has no such room. */
export function roomOf(key: string | null, plan: readonly PlanRoomRow[]): Room | null {
  if (key === null) return { key: null, name: WHOLE_HOME };
  return (
    selectionRooms(plan).find((r) => r.key === key) ??
    AI_SELECTION_TYPE_ROOMS.find((r) => r.key === key) ??
    null
  );
}

/**
 * A product picked from Shop the look names the kind of room its picture shows. When the plan has
 * exactly one room of that kind the product goes to that room, beside the concept it came from.
 */
export function productRoom(key: string | null, plan: readonly PlanRoomRow[]): Room | null {
  if (key?.startsWith('t:')) {
    const same = plan.filter(
      (r) =>
        r.type &&
        `t:${WorkspaceRoomType.catch('auto').parse(fromRoomType(r.type as RoomType))}` === key,
    );
    const only = same.length === 1 ? roomOf(`r:${same[0]!.id}`, plan) : null;
    if (only) return only;
  }
  return roomOf(key, plan);
}

/**
 * INT-02 (`mvx_ai_project_records`): Tatva AI pictures and products chosen for a home project. The
 * household reads (the professional role and strangers get the same PROJECT_NOT_FOUND); owner and
 * editor write. A choice points at a project asset, so the same reading rule that lets a person add
 * a picture to a project decides what they may choose. Writes hold the project's row lock, so a room
 * never has two chosen pictures. Nothing here reads or writes the approvals record.
 */
@Injectable()
export class AiSelectionsService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly features: FeatureFlagsService,
    private readonly audit: AuditService,
    private readonly assets: ProjectAssetsService,
  ) {}

  isOn(): Promise<boolean> {
    return this.features.isOn('mvx_ai_project_records');
  }

  private async assertOn(): Promise<void> {
    if (!(await this.isOn())) throw new ApiError('FEATURE_OFF');
    await this.assets.assertOn();
  }

  private async access(
    runner: Runner,
    actor: UserActor,
    projectId: string,
    need: 'view' | 'edit',
    opts?: { lock?: boolean },
  ) {
    const head = await projectAccess(runner, actor.userId, projectId, need, opts);
    if (head.role === 'professional') throw new ApiError('PROJECT_NOT_FOUND');
    if (need === 'edit' && head.archived) throw new ApiError('PROJECT_ARCHIVED');
    return head;
  }

  /** The rooms of the project's most recent live plan, as the Project Brain reads it. */
  private async planRooms(runner: Runner, projectId: string): Promise<PlanRoomRow[]> {
    return (await runner.execute(sql`
      SELECT r->>'id' AS id, r->>'name' AS name, r->>'type' AS type
        FROM (SELECT v.scene FROM home_plans p
                JOIN home_plan_versions v ON v.plan_id = p.id AND v.version = p.current_version
               WHERE p.project_id = ${projectId} AND p.deleted_at IS NULL
               ORDER BY p.updated_at DESC, p.id LIMIT 1) s
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(s.scene->'rooms') = 'array' THEN s.scene->'rooms' ELSE '[]'::jsonb END)
          WITH ORDINALITY x(r, n)
       WHERE r->>'id' IS NOT NULL
       ORDER BY n`)) as unknown as PlanRoomRow[];
  }

  private async read(
    runner: Runner,
    projectId: string,
    head: { name: string; role: ProjectRole; archived: boolean },
    /** Who reads. Only the maker of a picture is told where it was made. */
    readerId: string | null,
    /** The plan's rooms when the caller has just read them in the same transaction. */
    plan?: PlanRoomRow[],
  ): Promise<AiSelectionList> {
    const rows = (await runner.execute(sql`
      SELECT s.id, s.asset_id, s.role, s.room_key, s.room_name, s.label_key, s.note, s.created_at,
             coalesce(a.title, dp.title, cp.name) AS title, CASE WHEN rv.id IS NULL THEN NULL ELSE ${sql.raw(versionSeenNumberSql('rv'))} END AS version_number,
             s.source_run_id AS run_id, a.redesign_version_id,
             f.id AS file_id,
             CASE a.kind
               WHEN 'product' THEN cp.id IS NOT NULL AND cp.status = 'active'
               WHEN 'redesign_version' THEN f.id IS NOT NULL AND dp.deleted_at IS NULL
               ELSE f.id IS NOT NULL
             END AS available,
             rv.created_at AS made_at, src.id AS source_file_id,
             CASE WHEN dp.deleted_at IS NULL THEN dp.id END AS design_id, dp.kind AS design_kind,
             coalesce(rv.user_id, run.user_id) AS maker_id, run.capability::text AS capability
        FROM project_ai_selections s
        JOIN project_assets a ON a.id = s.asset_id AND a.deleted_at IS NULL
        LEFT JOIN redesign_versions rv ON rv.id = a.redesign_version_id
        LEFT JOIN design_projects dp ON dp.id = rv.project_id
        LEFT JOIN ai_run_outputs o ON o.id = a.ai_run_output_id
        LEFT JOIN ai_runs run ON run.id = s.source_run_id
        LEFT JOIN catalogue_products cp ON cp.id = a.catalogue_product_id
        LEFT JOIN files f ON f.id = coalesce(rv.file_id, o.file_id) AND f.deleted_at IS NULL
                         AND (f.purpose <> 'ai_output' OR f.moderation_status = 'approved')
        LEFT JOIN files src ON src.id = rv.original_file_id AND src.deleted_at IS NULL
                           AND src.moderation_status NOT IN ('flagged', 'removed')
       WHERE s.home_project_id = ${projectId} AND s.removed_at IS NULL
       ORDER BY s.room_name, (s.role = 'selected') DESC, s.created_at DESC, s.id
       LIMIT ${AI_SELECTION_LIMIT}`)) as unknown as Row[];
    // AI-12 FR-3: how each picture was made, for a client that reads it and only while saving and
    // sharing is on. A picture that is gone or taken down says nothing more.
    const facts =
      clientHasFeature(CLIENT_FEATURE.selectionFacts) &&
      (await this.features.isOn('mvx_ai_save_share'))
        ? await conceptFacts(
            this.handle.sql,
            rows.flatMap((r) =>
              r.available && r.redesign_version_id ? [r.redesign_version_id] : [],
            ),
          )
        : null;
    const factsPart = (r: Row): Pick<AiSelection, 'facts'> => {
      const f = r.redesign_version_id ? facts?.get(r.redesign_version_id) : undefined;
      return f && r.made_at
        ? { facts: { ...f, source_file_id: r.source_file_id, made_at: iso(r.made_at) } }
        : {};
    };
    const linked = clientHasFeature(CLIENT_FEATURE.selectionSource);
    const sourcePart = (r: Row): Pick<AiSelection, 'source'> => {
      const source = linked && readerId !== null && r.maker_id === readerId && selectionSource(r);
      return source ? { source } : {};
    };
    return {
      project_id: projectId,
      project_name: head.name,
      selections: rows.map((r): AiSelection => ({
        id: r.id,
        asset_id: r.asset_id,
        role: r.role,
        room_key: r.room_key,
        room_name: r.room_name,
        title: (r.title ?? '').trim().slice(0, 200) || 'Untitled',
        label_key: r.label_key,
        version_number: r.version_number === null ? null : Number(r.version_number),
        run_id: r.run_id,
        redesign_version_id: r.redesign_version_id,
        note: r.note,
        available: r.available,
        file_id: r.available ? r.file_id : null,
        created_at: iso(r.created_at),
        ...factsPart(r),
        ...sourcePart(r),
      })),
      rooms: selectionRooms(plan ?? (await this.planRooms(runner, projectId))),
      can_edit: projectRoleCan(head.role, 'edit') && !head.archived,
    };
  }

  /** The Project Brain's line per room. The caller has checked access; nothing while switched off. */
  async chosenRooms(projectId: string): Promise<ChosenRoom[] | null> {
    if (!(await this.isOn())) return null;
    const { selections } = await this.read(
      this.handle.db,
      projectId,
      { name: 'project', role: 'viewer', archived: false },
      null,
    );
    return selections
      .filter((s) => s.role === 'selected' && s.available)
      .map((s) => ({
        id: s.id,
        asset_id: s.asset_id,
        redesign_version_id: s.redesign_version_id,
        room_name: s.room_name,
        title: s.title,
        at: s.created_at,
      }));
  }

  /** The products chosen from Shop the look, by asset, and when. The caller has checked access. */
  async chosenProducts(projectId: string): Promise<Map<string, string>> {
    if (!(await this.isOn())) return new Map();
    const rows = (await this.handle.db.execute(sql`
      SELECT asset_id, created_at FROM project_ai_selections
       WHERE home_project_id = ${projectId} AND role = 'product' AND removed_at IS NULL
       LIMIT ${AI_SELECTION_LIMIT}`)) as unknown as { asset_id: string; created_at: string }[];
    return new Map(rows.map((r) => [r.asset_id, new Date(r.created_at).toISOString()]));
  }

  /** Where one press puts this picture. Only the maker of the picture is answered. */
  async target(actor: UserActor, versionId: string): Promise<AiSelectionTarget> {
    await this.assertOn();
    const db = this.handle.db;
    const [v] = (await db.execute(sql`
      SELECT dp.home_project_id FROM redesign_versions rv
        JOIN design_projects dp ON dp.id = rv.project_id AND dp.deleted_at IS NULL
       WHERE rv.id = ${versionId} AND rv.deleted_at IS NULL AND rv.user_id = ${actor.userId}`)) as unknown as {
      home_project_id: string | null;
    }[];
    if (!v) throw new ApiError('NOT_FOUND');
    const projects = (await db.execute(sql`
      SELECT hp.id, hp.name,
             (SELECT s.id FROM project_ai_selections s
                JOIN project_assets a ON a.id = s.asset_id AND a.deleted_at IS NULL
               WHERE s.home_project_id = hp.id AND a.redesign_version_id = ${versionId}
                 AND s.removed_at IS NULL
               ORDER BY (s.role = 'selected') DESC, s.created_at DESC LIMIT 1) AS selection_id
        FROM home_projects hp
       WHERE hp.deleted_at IS NULL AND hp.archived_at IS NULL
         AND (hp.owner_user_id = ${actor.userId}
              OR EXISTS (SELECT 1 FROM project_members m
                          WHERE m.project_id = hp.id AND m.user_id = ${actor.userId}
                            AND m.status = 'active' AND m.role = 'editor'))
       ORDER BY hp.last_activity_at DESC, hp.id LIMIT 50`)) as unknown as {
      id: string;
      name: string;
      selection_id: string | null;
    }[];
    // A design filed under a project goes there or nowhere: `assetFor` refuses any other.
    const open = v.home_project_id ? projects.filter((p) => p.id === v.home_project_id) : projects;
    const project = open.find((p) => p.selection_id) ?? (open.length === 1 ? open[0]! : null);
    const now = project
      ? await this.read(
          db,
          project.id,
          { name: project.name, role: 'editor', archived: false },
          actor.userId,
        )
      : null;
    return {
      project: project ? { id: project.id, name: project.name } : null,
      selection: now?.selections.find((s) => s.id === project?.selection_id) ?? null,
      rooms: now?.rooms ?? [],
      projects: open.map((p) => ({ id: p.id, name: p.name })),
    };
  }

  async list(actor: UserActor, projectId: string): Promise<AiSelectionList> {
    await this.assertOn();
    const head = await this.access(this.handle.db, actor, projectId, 'view');
    return this.read(this.handle.db, projectId, head, actor.userId);
  }

  /**
   * What the body names, as an asset of this project. A picture must be made by Tatva AI, its own
   * maker's, passed by moderation, and not from a design filed under a different home project.
   */
  private async assetFor(
    tx: Tx,
    actor: UserActor,
    projectId: string,
    body: AiSelectionCreate,
  ): Promise<{ id: string; isProduct: boolean; runId: string | null; roomType: string | null }> {
    let assetId = body.asset_id ?? null;
    if (!assetId) {
      const create: ProjectAssetCreate = body.redesign_version_id
        ? { kind: 'redesign_version', redesign_version_id: body.redesign_version_id }
        : body.ai_run_output_id
          ? { kind: 'ai_output', ai_run_output_id: body.ai_run_output_id }
          : { kind: 'product', catalogue_product_id: body.catalogue_product_id! };
      assetId = await this.assets.addInTx(tx, actor, projectId, create);
    }
    const [a] = (await tx.execute(sql`
      SELECT a.id, a.kind, a.made_with_ai, coalesce(rv.run_id, o.run_id) AS run_id,
             dp.home_project_id, dp.deleted_at AS design_deleted_at,
             coalesce(dp.room_type::text, odp.room_type::text) AS room_type,
             f.purpose::text AS purpose, f.moderation_status::text AS moderation, f.id AS file_id
        FROM project_assets a
        LEFT JOIN redesign_versions rv ON rv.id = a.redesign_version_id
        LEFT JOIN design_projects dp ON dp.id = rv.project_id
        LEFT JOIN ai_run_outputs o ON o.id = a.ai_run_output_id
        LEFT JOIN redesign_versions orv ON orv.run_id = o.run_id AND orv.file_id = o.file_id
        LEFT JOIN design_projects odp ON odp.id = orv.project_id
        LEFT JOIN files f ON f.id = coalesce(rv.file_id, o.file_id) AND f.deleted_at IS NULL
       WHERE a.id = ${assetId} AND a.project_id = ${projectId} AND a.deleted_at IS NULL
       LIMIT 1`)) as unknown as {
      id: string;
      kind: string;
      made_with_ai: boolean;
      run_id: string | null;
      home_project_id: string | null;
      design_deleted_at: string | null;
      room_type: string | null;
      purpose: string | null;
      moderation: string | null;
      file_id: string | null;
    }[];
    if (!a) throw new ApiError('PROJECT_NOT_FOUND');
    if (a.kind === 'product') {
      if (body.role !== 'product') throw new ApiError('ASSET_KIND_MISMATCH');
      return { id: a.id, isProduct: true, runId: null, roomType: null };
    }
    if (body.role === 'product' || !['redesign_version', 'ai_output'].includes(a.kind))
      throw new ApiError('ASSET_KIND_MISMATCH');
    // A failed run has no picture; an uploaded photo is not a Tatva AI concept.
    if (!a.file_id || !a.made_with_ai || a.design_deleted_at)
      throw new ApiError('ASSET_KIND_MISMATCH');
    if (a.home_project_id && a.home_project_id !== projectId)
      throw new ApiError('ASSET_KIND_MISMATCH');
    assertAiOutputReleasable(a.purpose, a.moderation);
    return { id: a.id, isProduct: false, runId: a.run_id, roomType: a.room_type };
  }

  /**
   * Makes room for a new chosen picture. The one chosen now becomes a concept. When the member can
   * see it and has not said to replace it, the write is refused and nothing changes.
   */
  private async clearRoom(
    tx: Tx,
    projectId: string,
    roomKey: string | null,
    exceptId: string | null,
    replace: boolean,
  ): Promise<void> {
    const [now] = (await tx.execute(sql`
      SELECT s.id, s.room_name, a.deleted_at IS NULL AS shown FROM project_ai_selections s
        JOIN project_assets a ON a.id = s.asset_id
       WHERE s.home_project_id = ${projectId} AND coalesce(s.room_key, '') = ${roomKey ?? ''}
         AND s.role = 'selected' AND s.removed_at IS NULL
         ${exceptId ? sql`AND s.id <> ${exceptId}` : sql``}`)) as unknown as {
      id: string;
      room_name: string;
      shown: boolean;
    }[];
    if (!now) return;
    if (now.shown && !replace)
      throw new ApiError('AI_SELECTION_ROOM_TAKEN', { room_name: now.room_name });
    await tx.execute(sql`UPDATE project_ai_selections SET role = 'concept' WHERE id = ${now.id}`);
  }

  private async note(
    tx: Tx,
    actor: UserActor,
    projectId: string,
    action: string,
    after: Record<string, unknown>,
  ): Promise<void> {
    await this.audit.write(tx, {
      actor: { actorType: 'user', actorId: actor.userId },
      action: `project_ai_selection.${action}`,
      entityType: 'home_project',
      entityId: projectId,
      after,
    });
  }

  /** Choosing the same picture for the same room twice answers the record that is there. */
  async create(
    actor: UserActor,
    projectId: string,
    body: AiSelectionCreate,
  ): Promise<{ created: boolean; body: AiSelectionWrite }> {
    await this.assertOn();
    return this.handle.db.transaction(async (tx) => {
      const head = await this.access(tx, actor, projectId, 'edit', { lock: true });
      const asset = await this.assetFor(tx, actor, projectId, body);
      const plan = await this.planRooms(tx, projectId);
      const room =
        body.room_key === undefined
          ? defaultRoom(asset.roomType, plan)
          : asset.isProduct
            ? productRoom(body.room_key, plan)
            : roomOf(body.room_key, plan);
      if (!room)
        throw new ApiError('VALIDATION_FAILED', {
          fields: [{ field: 'room_key', rule: 'unknown_room' }],
        });
      const [same] = (await tx.execute(sql`
        SELECT id, role FROM project_ai_selections
         WHERE home_project_id = ${projectId} AND asset_id = ${asset.id}
           AND coalesce(room_key, '') = ${room.key ?? ''} AND removed_at IS NULL`)) as unknown as {
        id: string;
        role: AiSelectionRole;
      }[];
      if (body.role === 'selected')
        await this.clearRoom(tx, projectId, room.key, same?.id ?? null, body.replace);
      let id: string;
      if (same) {
        id = same.id;
        // Asking for a concept never takes away a choice already made.
        if (body.role === 'selected' && same.role === 'concept')
          await tx.execute(
            sql`UPDATE project_ai_selections SET role = 'selected' WHERE id = ${id}`,
          );
        if (body.note !== undefined) await this.setNote(tx, actor, id, body.note);
      } else {
        await this.assertRoom(tx, projectId);
        const text = body.note ?? null;
        const [row] = (await tx.execute(sql`
          INSERT INTO project_ai_selections
            (home_project_id, asset_id, room_key, room_name, role, source_run_id, label_key, note,
             note_by, created_by)
          VALUES (${projectId}, ${asset.id}, ${room.key}, ${room.name}, ${body.role}, ${asset.runId},
                  ${asset.isProduct ? null : 'ai_concept'}, ${text}, ${text ? actor.userId : null},
                  ${actor.userId})
          RETURNING id`)) as unknown as { id: string }[];
        id = row!.id;
      }
      await this.note(tx, actor, projectId, 'choose', {
        selection_id: id,
        asset_id: asset.id,
        role: body.role,
        room_key: room.key,
      });
      return {
        created: !same,
        body: { selection_id: id, list: await this.read(tx, projectId, head, actor.userId, plan) },
      };
    });
  }

  private async setNote(tx: Tx, actor: UserActor, id: string, text: string | null) {
    await tx.execute(sql`
      UPDATE project_ai_selections SET note = ${text}, note_by = ${text ? actor.userId : null}
       WHERE id = ${id}`);
  }

  private async one(tx: Tx, projectId: string, id: string, removed: boolean) {
    const [row] = (await tx.execute(sql`
      SELECT s.id, s.asset_id, s.role, s.room_key FROM project_ai_selections s
        JOIN project_assets a ON a.id = s.asset_id AND a.deleted_at IS NULL
       WHERE s.id = ${id} AND s.home_project_id = ${projectId}
         AND ${
           removed
             ? sql`s.removed_at > now() - make_interval(days => ${AI_SELECTION_UNDO_DAYS}::int)`
             : sql`s.removed_at IS NULL`
         }`)) as unknown as {
      id: string;
      asset_id: string;
      role: AiSelectionRole;
      room_key: string | null;
    }[];
    if (!row) throw new ApiError('NOT_FOUND');
    return row;
  }

  async update(
    actor: UserActor,
    projectId: string,
    id: string,
    body: AiSelectionPatch,
  ): Promise<AiSelectionWrite> {
    await this.assertOn();
    return this.handle.db.transaction(async (tx) => {
      const head = await this.access(tx, actor, projectId, 'edit', { lock: true });
      const row = await this.one(tx, projectId, id, false);
      let keep = row.id;
      if (body.role && row.role === 'product') throw new ApiError('ASSET_KIND_MISMATCH');
      let role = body.role ?? row.role;
      const roomChanged = body.room_key !== undefined && body.room_key !== row.room_key;
      if (roomChanged || role !== row.role) {
        const room = roomChanged
          ? roomOf(body.room_key!, await this.planRooms(tx, projectId))
          : null;
        if (roomChanged && !room)
          throw new ApiError('VALIDATION_FAILED', {
            fields: [{ field: 'room_key', rule: 'unknown_room' }],
          });
        const key = room ? room.key : row.room_key;
        // The same picture is already on that room: one record is kept, the older one there.
        const [twin] = (await tx.execute(sql`
          SELECT id, role FROM project_ai_selections
           WHERE home_project_id = ${projectId} AND asset_id = ${row.asset_id} AND id <> ${row.id}
             AND coalesce(room_key, '') = ${key ?? ''} AND removed_at IS NULL`)) as unknown as {
          id: string;
          role: AiSelectionRole;
        }[];
        // Already the chosen one there: moving a copy onto it never takes that choice away.
        if (twin?.role === 'selected') role = 'selected';
        else if (role === 'selected')
          await this.clearRoom(tx, projectId, key, row.id, body.replace);
        if (twin) {
          await tx.execute(
            sql`UPDATE project_ai_selections SET removed_at = now() WHERE id = ${row.id}`,
          );
          await tx.execute(
            sql`UPDATE project_ai_selections SET role = ${role} WHERE id = ${twin.id}`,
          );
          keep = twin.id;
        } else {
          await tx.execute(sql`
            UPDATE project_ai_selections
               SET role = ${role}, room_key = ${key}
                   ${room ? sql`, room_name = ${room.name}` : sql``}
             WHERE id = ${row.id}`);
        }
      }
      if (body.note !== undefined) await this.setNote(tx, actor, keep, body.note);
      await this.note(tx, actor, projectId, 'change', { selection_id: keep, role });
      return { selection_id: keep, list: await this.read(tx, projectId, head, actor.userId) };
    });
  }

  /**
   * No longer chosen, at once; it can come back for 30 days. The picture stays among what is saved in
   * the project (it may have been saved there on its own), and the words on screen say so.
   */
  async remove(actor: UserActor, projectId: string, id: string): Promise<void> {
    await this.assertOn();
    await this.handle.db.transaction(async (tx) => {
      await this.access(tx, actor, projectId, 'edit', { lock: true });
      const row = await this.one(tx, projectId, id, false);
      await tx.execute(
        sql`UPDATE project_ai_selections SET removed_at = now() WHERE id = ${row.id}`,
      );
      await this.note(tx, actor, projectId, 'remove', { selection_id: row.id });
    });
  }

  /** Under the project's lock: one more picture still fits. */
  private async assertRoom(tx: Tx, projectId: string): Promise<void> {
    const [n] = (await tx.execute(sql`
      SELECT count(*)::int AS n FROM project_ai_selections
       WHERE home_project_id = ${projectId} AND removed_at IS NULL`)) as unknown as { n: number }[];
    if (Number(n?.n ?? 0) >= AI_SELECTION_LIMIT) throw new ApiError('AI_SELECTION_LIMIT_REACHED');
  }

  /** Back as it was, or as a concept when the room has another chosen picture by now. */
  async undo(actor: UserActor, projectId: string, id: string): Promise<AiSelectionWrite> {
    await this.assertOn();
    return this.handle.db.transaction(async (tx) => {
      const head = await this.access(tx, actor, projectId, 'edit', { lock: true });
      const row = await this.one(tx, projectId, id, true);
      const [clash] = (await tx.execute(sql`
        SELECT bool_or(role = 'selected') AS taken, bool_or(asset_id = ${row.asset_id}) AS twin
          FROM project_ai_selections
         WHERE home_project_id = ${projectId} AND coalesce(room_key, '') = ${row.room_key ?? ''}
           AND removed_at IS NULL`)) as unknown as {
        taken: boolean | null;
        twin: boolean | null;
      }[];
      if (!clash?.twin) {
        await this.assertRoom(tx, projectId);
        await tx.execute(sql`
          UPDATE project_ai_selections
             SET removed_at = NULL,
                 role = ${row.role === 'selected' && clash?.taken ? 'concept' : row.role}
           WHERE id = ${row.id}`);
      }
      await this.note(tx, actor, projectId, 'undo', { selection_id: row.id });
      return { selection_id: row.id, list: await this.read(tx, projectId, head, actor.userId) };
    });
  }
}
