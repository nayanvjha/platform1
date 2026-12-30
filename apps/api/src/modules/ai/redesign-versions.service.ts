import { Inject, Injectable } from '@nestjs/common';
import type {
  DuplicateRedesignVersion,
  RedesignVersion,
  RedesignVersionKind,
  RedesignVersionList,
} from '@tatva/contracts';
import { type DbHandle } from '@tatva/db';
import type { TransactionSql } from 'postgres';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { assertAiOutputNotHeld } from './output-review';

interface VersionRow {
  id: string;
  project_id: string;
  number: number;
  kind: RedesignVersionKind;
  file_id: string;
  original_file_id: string;
  made_with_ai: boolean;
  run_id: string | null;
  source_version_id: string | null;
  note: string | null;
  label: string | null;
  created_at: Date;
}

/**
 * EC-011 versions of a room redesign (home design ecosystem Prompt 011, spec EC-R-10). The timeline
 * only grows: the person's photo, every kept variation, and copies (D-EC-1101). Restore moves the
 * project's current pointer and checks the caller saw the pointer as it is (D-EC-1102), duplicate
 * starts a new project (D-EC-1103), and the note is the one thing that changes on a version. AI-12
 * FR-10: the owner may delete one version; nothing else ever takes one away.
 */
@Injectable()
export class RedesignVersionsService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly features: FeatureFlagsService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: UserActor, projectId: string): Promise<RedesignVersionList> {
    await this.features.assertOn('ai_redesign');
    return this.timeline(actor.userId, projectId);
  }

  async restore(
    actor: UserActor,
    versionId: string,
    expectedCurrent: string | null,
  ): Promise<RedesignVersionList> {
    await this.features.assertOn('ai_redesign');
    const version = await this.own(actor.userId, versionId);
    await this.db.sql.begin(async (tx) => {
      const [p] = await tx<{ current: string | null }[]>`
        SELECT current_redesign_version_id AS current FROM design_projects
         WHERE id = ${version.project_id} AND owner_user_id = ${actor.userId} AND deleted_at IS NULL
           FOR UPDATE`;
      if (!p) throw new ApiError('NOT_FOUND');
      if (p.current !== expectedCurrent) {
        throw new ApiError('DESIGN_VERSION_CONFLICT', { current_version_id: p.current });
      }
      await this.assertLive(tx, version.id);
      const [picture] = await tx<{ purpose: string; moderation: string }[]>`
        SELECT purpose::text AS purpose, moderation_status::text AS moderation
          FROM files WHERE id = ${version.file_id}`;
      assertAiOutputNotHeld(picture?.purpose, picture?.moderation);
      await tx`
        UPDATE design_projects SET current_redesign_version_id = ${version.id}, updated_at = now()
         WHERE id = ${version.project_id}`;
    });
    return this.timeline(actor.userId, version.project_id);
  }

  /** The note and (ARD 10) the label; an empty value clears it, an absent key keeps it. */
  async note(
    actor: UserActor,
    versionId: string,
    patch: { note?: string; label?: string },
  ): Promise<RedesignVersion> {
    await this.features.assertOn('ai_redesign');
    const version = await this.own(actor.userId, versionId);
    if (patch.note !== undefined) {
      await this.db.sql`
        UPDATE redesign_versions SET note = ${patch.note === '' ? null : patch.note}, note_updated_at = now()
         WHERE id = ${version.id}`;
    }
    if (patch.label !== undefined) {
      await this.db.sql`
        UPDATE redesign_versions SET label = ${patch.label === '' ? null : patch.label}
         WHERE id = ${version.id}`;
    }
    const list = await this.timeline(actor.userId, version.project_id);
    return list.items.find((v) => v.id === version.id)!;
  }

  /**
   * AI-12 FR-10: deletes one picture of a design. It leaves the timeline and the results, every link
   * and send of it stops, and it comes off the home project's record and the element locks; the
   * newest version left becomes the current one. The file goes with the retention sweep. Copies
   * already sent, and a picture put on a moodboard, stay. Pressing it again changes nothing.
   *
   * 409 `INVALID_STATE` with `reason`: `original` (the person's own photo), `approved` (withdraw the
   * approval first), `published` (withdraw the page first) or `under_review` (a reported page).
   */
  async remove(actor: UserActor, versionId: string): Promise<RedesignVersionList> {
    await this.features.assertOn('ai_redesign');
    await this.features.assertOn('mvx_ai_save_share');
    const me = actor.userId;
    const projectId = await this.db.sql.begin(async (tx) => {
      const [v] = await tx<
        {
          id: string;
          project_id: string;
          kind: RedesignVersionKind;
          file_id: string | null;
          run_id: string | null;
          deleted: boolean;
          approved: boolean;
          published: boolean;
          under_review: boolean;
        }[]
      >`
        SELECT v.id, v.project_id, v.kind, v.file_id, v.run_id, v.deleted_at IS NOT NULL AS deleted,
               p.approved_redesign_version_id IS NOT DISTINCT FROM v.id AS approved,
               EXISTS (SELECT 1 FROM publications pb
                        WHERE pb.item_kind = 'ai_concept' AND pb.item_id = v.id
                          AND pb.status <> 'withdrawn') AS published,
               EXISTS (SELECT 1 FROM publications pb
                        JOIN reports r ON r.target_type = 'publication' AND r.target_id = pb.id
                                      AND r.status NOT IN ('actioned', 'dismissed')
                        WHERE pb.item_kind = 'ai_concept' AND pb.item_id = v.id) AS under_review
          FROM redesign_versions v
          JOIN design_projects p ON p.id = v.project_id AND p.deleted_at IS NULL
         WHERE v.id = ${versionId} AND p.owner_user_id = ${me}
           FOR UPDATE OF p, v`;
      if (!v) throw new ApiError('NOT_FOUND');
      if (v.deleted) return v.project_id;
      const reason =
        v.kind === 'original'
          ? 'original'
          : v.approved
            ? 'approved'
            : v.published
              ? 'published'
              : v.under_review
                ? 'under_review'
                : null;
      if (reason) throw new ApiError('INVALID_STATE', { reason });

      await tx`UPDATE redesign_versions SET deleted_at = now() WHERE id = ${v.id}`;
      const stopped = await tx`
        UPDATE redesign_shares SET revoked_at = now() WHERE version_id = ${v.id} AND revoked_at IS NULL`;
      await tx`
        UPDATE design_projects p
           SET current_redesign_version_id = CASE WHEN p.current_redesign_version_id = ${v.id}
                 THEN (SELECT x.id FROM redesign_versions x
                        WHERE x.project_id = p.id AND x.deleted_at IS NULL
                        ORDER BY x.number DESC LIMIT 1)
                 ELSE p.current_redesign_version_id END,
               workspace_settings = CASE
                 WHEN p.workspace_settings -> 'element_locks' ->> 'source_version_id' = ${v.id}
                 THEN p.workspace_settings - 'element_locks' ELSE p.workspace_settings END,
               updated_at = now()
         WHERE p.id = ${v.project_id}`;
      const [branch] = await tx<{ id: string }[]>`
        SELECT id FROM redesign_versions
         WHERE project_id = ${v.project_id} AND file_id = ${v.file_id} AND deleted_at IS NULL LIMIT 1`;
      const homes = await tx<{ project_id: string }[]>`
        UPDATE project_assets a SET deleted_at = now()
         WHERE a.deleted_at IS NULL
           AND (a.redesign_version_id = ${v.id}
                OR (${!branch}::boolean AND a.ai_run_output_id IN (
                      SELECT o.id FROM ai_run_outputs o
                       WHERE o.run_id = ${v.run_id} AND o.file_id = ${v.file_id})))
        RETURNING a.project_id`;
      if (!branch) {
        // Nothing in the design shows the picture any more: its use ends, so retention may take it.
        await tx`
          UPDATE room_redesigns SET saved_file_id = NULL, saved_at = NULL
           WHERE project_id = ${v.project_id} AND saved_file_id = ${v.file_id}`;
        await tx`
          UPDATE ai_run_outputs o SET kept = false, kept_at = NULL
           WHERE o.run_id = ${v.run_id} AND o.file_id = ${v.file_id}
             AND NOT EXISTS (SELECT 1 FROM board_items b WHERE b.ai_run_output_id = o.id)`;
        for (const home of new Set(homes.map((x) => x.project_id))) {
          await tx`
            UPDATE home_projects SET cover_file_id = NULL, updated_at = updated_at
             WHERE id = ${home} AND cover_file_id = ${v.file_id}`;
        }
      }
      await this.audit.writeSql(tx, {
        actor: { actorType: 'user', actorId: me },
        action: 'redesign_version.delete',
        entityType: 'design_project',
        entityId: v.project_id,
        after: { version_id: v.id, kind: v.kind, revoked: stopped.count, records: homes.length },
      });
      return v.project_id;
    });
    return this.timeline(me, projectId);
  }

  /** A new project whose first version is a copy of this one (with the same "before" photo). */
  async duplicate(
    actor: UserActor,
    versionId: string,
    body: DuplicateRedesignVersion,
  ): Promise<RedesignVersionList> {
    await this.features.assertOn('ai_redesign');
    const version = await this.own(actor.userId, versionId);
    if (body.same_project) {
      // ARD 10 Branch: a copy in the same project, its parent the version, made current.
      await this.db.sql.begin(async (tx) => {
        await tx`SELECT id FROM design_projects WHERE id = ${version.project_id} FOR UPDATE`;
        await this.assertLive(tx, version.id);
        await this.add(tx, {
          projectId: version.project_id,
          userId: actor.userId,
          kind: 'copy',
          fileId: version.file_id,
          originalFileId: version.original_file_id,
          madeWithAi: version.made_with_ai,
          runId: version.run_id,
          sourceVersionId: version.id,
          note: version.note,
          makeCurrent: true,
        });
      });
      return this.timeline(actor.userId, version.project_id);
    }
    const projectId = await this.db.sql.begin(async (tx) => {
      const [source] = await tx<
        {
          title: string;
          room_type: string;
          kind: string;
          workspace_settings: unknown;
          source_photo_set_id: string | null;
          source_file_id: string | null;
        }[]
      >`
        SELECT title, room_type, kind, workspace_settings, source_photo_set_id, source_file_id
          FROM design_projects WHERE id = ${version.project_id}`;
      const title = (body.title ?? `Copy of ${source!.title}`).slice(0, 80);
      // ARD 03C: a copy of a workspace project is a workspace project with the same photo and
      // settings draft, so it opens in the workspace and can generate. T2: the element locks name
      // versions of the old project, so the copy starts with none.
      const workspace = source!.kind === 'workspace';
      const [p] = await tx<{ id: string }[]>`
        INSERT INTO design_projects (owner_user_id, title, room_type, kind, workspace_settings,
                                     source_photo_set_id, source_file_id, last_opened_at)
        VALUES (${actor.userId}, ${title}, ${source!.room_type}::room_type, ${source!.kind},
                ${JSON.stringify(workspace ? (source!.workspace_settings ?? {}) : {})}::jsonb - 'element_locks',
                ${workspace ? source!.source_photo_set_id : null},
                ${workspace ? source!.source_file_id : null}, ${workspace ? new Date().toISOString() : null})
        RETURNING id`;
      await this.add(tx, {
        projectId: p!.id,
        userId: actor.userId,
        kind: 'copy',
        fileId: version.file_id,
        originalFileId: version.original_file_id,
        madeWithAi: version.made_with_ai,
        runId: version.run_id,
        sourceVersionId: version.id,
        note: version.note,
        makeCurrent: true,
      });
      return p!.id;
    });
    return this.timeline(actor.userId, projectId);
  }

  /**
   * ARD 03C: the timeline for the workspace payload, which checks `ai_workspace` itself (the
   * versions routes keep checking `ai_redesign`).
   */
  async listFor(userId: string, projectId: string): Promise<RedesignVersionList> {
    return this.timeline(userId, projectId);
  }

  // ---- used by the redesign service ---------------------------------------------------------

  /**
   * Adds a version unless the same image is already in the project, and returns its id. Run inside
   * a transaction: the project row is locked so numbers never collide. `makeCurrent` moves the
   * pointer to it; `ifNoCurrent` only when the project has none yet.
   */
  async add(
    tx: TransactionSql,
    v: {
      projectId: string;
      userId: string;
      kind: RedesignVersionKind;
      fileId: string;
      originalFileId: string;
      madeWithAi: boolean;
      runId: string | null;
      sourceVersionId: string | null;
      note?: string | null;
      makeCurrent?: boolean;
      ifNoCurrent?: boolean;
    },
  ): Promise<string> {
    await tx`SELECT 1 FROM design_projects WHERE id = ${v.projectId} FOR UPDATE`;
    // ARD 10: a same-project branch (`copy`) shares its parent's file, so it is always a new row.
    const [existing] =
      v.kind === 'copy'
        ? []
        : await tx<{ id: string }[]>`
      SELECT id FROM redesign_versions
       WHERE project_id = ${v.projectId} AND file_id = ${v.fileId} AND kind <> 'copy'`;
    let id = existing?.id;
    if (id) {
      // AI-12 FR-10: adding the same picture again brings a deleted version back.
      await tx`UPDATE redesign_versions SET deleted_at = NULL WHERE id = ${id} AND deleted_at IS NOT NULL`;
    } else {
      const [row] = await tx<{ id: string }[]>`
        INSERT INTO redesign_versions
          (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai, run_id,
           source_version_id, note)
        SELECT ${v.projectId}, ${v.userId}, COALESCE(max(number), 0) + 1, ${v.kind}, ${v.fileId},
               ${v.originalFileId}, ${v.madeWithAi}, ${v.runId}, ${v.sourceVersionId}, ${v.note ?? null}
          FROM redesign_versions WHERE project_id = ${v.projectId}
        RETURNING id`;
      id = row!.id;
    }
    if (v.makeCurrent) {
      await tx`
        UPDATE design_projects SET current_redesign_version_id = ${id}, updated_at = now()
         WHERE id = ${v.projectId}`;
    } else if (v.ifNoCurrent) {
      await tx`
        UPDATE design_projects SET current_redesign_version_id = ${id}
         WHERE id = ${v.projectId} AND current_redesign_version_id IS NULL`;
    }
    return id;
  }

  /** The version holding this image in the project, if there is one. */
  async byFile(
    tx: TransactionSql,
    projectId: string,
    fileId: string,
  ): Promise<{ id: string; original_file_id: string } | null> {
    const [row] = await tx<{ id: string; original_file_id: string }[]>`
      SELECT id, original_file_id FROM redesign_versions
       WHERE project_id = ${projectId} AND file_id = ${fileId} AND kind <> 'copy'`;
    return row ?? null;
  }

  // -------------------------------------------------------------------------------------------

  /** Asked again once the project is locked: a delete may have landed since the version was read. */
  private async assertLive(tx: TransactionSql, versionId: string): Promise<void> {
    const [live] = await tx`
      SELECT 1 FROM redesign_versions WHERE id = ${versionId} AND deleted_at IS NULL`;
    if (!live) throw new ApiError('NOT_FOUND');
  }

  private async own(userId: string, versionId: string): Promise<VersionRow> {
    const [row] = await this.db.sql<VersionRow[]>`
      SELECT v.id, v.project_id, v.number, v.kind, v.file_id, v.original_file_id, v.made_with_ai,
             v.run_id, v.source_version_id, v.note, v.label, v.created_at
        FROM redesign_versions v
        JOIN design_projects p ON p.id = v.project_id AND p.deleted_at IS NULL
       WHERE v.id = ${versionId} AND v.deleted_at IS NULL AND p.owner_user_id = ${userId}`;
    if (!row) throw new ApiError('NOT_FOUND');
    return row;
  }

  private async timeline(userId: string, projectId: string): Promise<RedesignVersionList> {
    const [p] = await this.db.sql<{ id: string; title: string; current: string | null }[]>`
      SELECT id, title, current_redesign_version_id AS current FROM design_projects
       WHERE id = ${projectId} AND owner_user_id = ${userId} AND deleted_at IS NULL`;
    if (!p) throw new ApiError('NOT_FOUND');
    const rows = await this.db.sql<VersionRow[]>`
      SELECT v.id, v.project_id, v.number, v.kind, v.file_id, v.original_file_id, v.made_with_ai,
             v.run_id, v.source_version_id, v.note, v.label, v.created_at
        FROM redesign_versions v
        JOIN files f ON f.id = v.file_id AND f.deleted_at IS NULL
       WHERE v.project_id = ${projectId} AND v.deleted_at IS NULL
       ORDER BY v.number`;
    return {
      project_id: p.id,
      project_title: p.title,
      current_version_id: p.current,
      items: rows.map((r) => ({
        id: r.id,
        project_id: r.project_id,
        number: Number(r.number),
        kind: r.kind,
        file_id: r.file_id,
        original_file_id: r.original_file_id,
        made_with_ai: r.made_with_ai,
        run_id: r.run_id,
        source_version_id: r.source_version_id,
        note: r.note,
        label: r.label,
        is_current: r.id === p.current,
        created_at: new Date(r.created_at).toISOString(),
      })),
    };
  }
}
