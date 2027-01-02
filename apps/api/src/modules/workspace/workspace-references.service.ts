import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  AddMoodboardReferences,
  AddWorkspaceReference,
  CLIENT_FEATURE,
  MOODBOARD_REFERENCE_ROLES,
  REFERENCE_WORDS_FIELD,
  ReferenceSource,
  canEditReferenceWords,
  moodboardColours,
  referenceRoleLimit,
  referenceWordTags,
  type IdeaReferenceRights,
  PatchWorkspaceReference,
  ReferenceAnalysis,
  WORKSPACE_MAX_REFERENCES,
  sortReferences,
  type ProviderFeatures,
  type ReferenceRole,
  type SpecReference,
  type WorkspaceProject,
  type WorkspaceReference,
} from '@tatva/contracts';
import { referenceAnalysisIssues, type AiRegistry } from '@tatva/ai';
import { type DbHandle } from '@tatva/db';
import { type Storage } from '@tatva/storage';
import { sql } from 'drizzle-orm';
import type { TransactionSql } from 'postgres';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { clientHasFeature } from '../../common/request-context';
import { DB, STORAGE } from '../../infra/infra.module';
import { AiGatewayService } from '../ai/gateway.service';
import { AI_REGISTRY } from '../ai/registry.token';
import { iso, pgArray } from '../ai/sql-values';
import { assertRightsStand, usableAsReference } from '../files/ai-use';
import { IdeasService } from '../ideas/ideas.service';
import { projectRoleCan, viewableProjects } from '../projects/project-access';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';

/** How long an add waits for a closing analysis run to end before it starts the next one. */
const CLOSING_WAIT_MS = 5_000;
const CLOSING_STEP_MS = 250;

export interface ReferenceRow {
  id: string;
  file_id: string;
  role: string;
  analysis_status: string;
  analysis: unknown;
  created_at: Date | string;
  analysis_run_id?: string | null;
  source?: unknown;
  collection_item_id?: string | null;
  rights_file_id?: string | null;
}

/** A picture the member may use, found on the server from an idea or a moodboard item. */
interface SourcePicture {
  file_id: string;
  source: ReferenceSource & { document_id?: string };
}
/** The largest picture a reference copy reads. */
const COPY_MAX_BYTES = 20 * 1024 * 1024;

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

/** The per-member lock the add route and the J-30 claim step share (the active-run rule is per member). */
export const referenceLockKey = (userId: string) => `ws_ref:${userId}`;

/** Where a row's picture came from: a library picture has its own column (0482). */
function sourceOf(r: { source?: unknown; collection_item_id?: string | null }) {
  return r.collection_item_id
    ? { kind: 'collection_item' as const, id: r.collection_item_id }
    : json<NonNullable<WorkspaceReference['source']>>(r.source);
}

/** ARD 08: a stored row as the payload shows it (an unreadable reading reads as null). */
export function toWorkspaceReference(r: ReferenceRow, withSource = false): WorkspaceReference {
  const a = ReferenceAnalysis.safeParse(json(r.analysis));
  const from = withSource ? sourceOf(r) : null;
  // A build that does not know library pictures is not told of one: it reads the kinds closed.
  const source =
    from?.kind === 'collection_item' && !clientHasFeature(CLIENT_FEATURE.libraryReferences)
      ? null
      : from;
  return {
    id: r.id,
    file_id: r.file_id,
    role: r.role as ReferenceRole,
    status: r.analysis_status as WorkspaceReference['status'],
    analysis: a.success ? a.data : null,
    created_at: iso(r.created_at),
    ...(source ? { source } : {}),
  };
}

/** Whether a role says anything in this preservation mode (layout only for conceptual ideas). */
function roleApplies(role: ReferenceRole, mode: string): boolean {
  return role !== 'layout' || mode === 'conceptual';
}

/**
 * ARD 08: member inspiration pictures for a workspace project (`workspace_references`). Kept apart
 * from the catalogue reference path (`referenceFileIds`, permission rows): a member picture is the
 * actor's own `ai_reference` file and is read by `reference_analysis` before any generation uses it.
 *
 * One `reference_analysis` run per member at a time (the active-run rule). An add takes the
 * per-member lock and the project row: with no open run it starts one for every pending row of the
 * project; otherwise the row stays `pending` and the open run claims it before it ends (J-30 takes
 * the same lock). A run that has closed its claims but not yet ended is waited for briefly.
 */
@Injectable()
export class WorkspaceReferencesService {
  private readonly logger = new Logger(WorkspaceReferencesService.name);
  /** Tests shorten it. */
  closingWaitMs = CLOSING_WAIT_MS;

  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly features: FeatureFlagsService,
    private readonly settings: SettingsService,
    private readonly gateway: AiGatewayService,
    @Inject(AI_REGISTRY) private readonly registry: AiRegistry,
    @Inject(STORAGE) private readonly storage: Storage,
    private readonly ideas: IdeasService,
  ) {}

  /** 404 unless `ai_workspace_references` is on (the workspace flag is checked by the caller). */
  assertOn(): Promise<void> {
    return this.features.assertOn('ai_workspace_references');
  }

  list(projectId: string): Promise<ReferenceRow[]> {
    return this.db.sql<ReferenceRow[]>`
      SELECT id, file_id, role, analysis_status, analysis, created_at, analysis_run_id, source,
             collection_item_id, rights_file_id
        FROM workspace_references
       WHERE project_id = ${projectId} AND deleted_at IS NULL
       ORDER BY created_at`;
  }

  /** `references_state` for the payload. */
  async state(actor: UserActor): Promise<WorkspaceProject['references_state']> {
    if (!(await this.features.isOn('ai_workspace_references'))) return 'off';
    const status = await this.gateway
      .capabilityStatus(actor, 'reference_analysis')
      .catch(() => ({ enabled: false }));
    return status.enabled ? 'on' : 'not_set_up';
  }

  private async maxReferences(): Promise<number> {
    const stored = await this.settings.getOptional(
      SETTING.aiWorkspace.key,
      SETTING.aiWorkspace.schema,
    );
    return stored?.max_references ?? WORKSPACE_MAX_REFERENCES;
  }

  /**
   * `POST /workspace/projects/:id/references`. Order (after flag and owner): body (400), the
   * gateway's refusals for `reference_analysis` (503, 403) before any write, the file (404), its
   * size (422 `too_small`), then under the lock: the limit (422 `reference_limit`), a duplicate (422
   * `duplicate`), the row, and the run (quota 429 rolls the row back).
   */
  async add(actor: UserActor, projectId: string, rawBody: unknown): Promise<void> {
    await this.assertOn();
    const body = new ZodPipe(AddWorkspaceReference).transform(rawBody ?? {});
    if (body.source) {
      await this.features.assertOn('mvx_ai_references');
      const picture =
        body.source.kind === 'idea'
          ? await this.ideaPicture(actor, body.source.id)
          : body.source.kind === 'collection_item'
            ? await this.libraryPicture(body.source.id)
            : await this.moodboardItem(actor, body.source.id);
      await this.addPictures(actor, projectId, [{ ...picture, role: body.role }]);
      return;
    }
    await this.assertRoleFree(projectId, body.role);
    await this.gateway.preflight(actor, 'reference_analysis');
    const [file] = await this.db.sql<{ width: number | null; height: number | null }[]>`
      SELECT width, height FROM files
       WHERE id = ${body.file_id!} AND owner_user_id = ${actor.userId} AND purpose = 'ai_reference'
         AND scan_status = 'clean' AND deleted_at IS NULL`;
    if (!file) throw new ApiError('NOT_FOUND');
    const intake = await this.settings.get(SETTING.aiIntake.key, SETTING.aiIntake.schema);
    if (Math.min(Number(file.width ?? 0), Number(file.height ?? 0)) < intake.min_edge) {
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.file_id', rule: 'too_small', min: intake.min_edge }],
      });
    }
    const max = await this.maxReferences();
    // Quota and envelope answer before any write (429, 503).
    await this.gateway.assertWithinLimits(actor.userId, 'reference_analysis');
    const oneEach = await this.answersSources();
    let inserted = '';
    await this.withLock(actor.userId, projectId, async (tx) => {
      const live = await tx<{ file_id: string; role: string }[]>`
        SELECT file_id, role FROM workspace_references WHERE project_id = ${projectId} AND deleted_at IS NULL`;
      if (live.some((r) => r.file_id === body.file_id)) {
        throw new ApiError('VALIDATION_FAILED', {
          issues: [{ path: '$.file_id', rule: 'duplicate' }],
        });
      }
      if (live.length >= max) {
        throw new ApiError('VALIDATION_FAILED', {
          issues: [{ path: '$.file_id', rule: 'reference_limit', max }],
        });
      }
      // Asked again under the lock: two adds at once never take the same part.
      if (oneEach) this.roleFree(live, body.role);
      const [row] = await tx<{ id: string }[]>`
        INSERT INTO workspace_references (project_id, user_id, file_id, role)
        VALUES (${projectId}, ${actor.userId}, ${body.file_id!}, ${body.role})
        RETURNING id`;
      inserted = row!.id;
    });
    // The gateway checks the live row from its own connection, so the row is committed first; a
    // refusal there (quota, envelope) removes it again, so a refused add leaves nothing behind.
    try {
      await this.withLock(actor.userId, projectId, (tx) => this.startIfIdle(tx, actor, projectId));
    } catch (err) {
      await this.db
        .sql`DELETE FROM workspace_references WHERE id = ${inserted} AND analysis_status = 'pending'`;
      throw err;
    }
  }

  /** `PATCH .../references/:refId`: the role (no new reading), or `retry` on a failed picture. */
  async patch(actor: UserActor, projectId: string, refId: string, rawBody: unknown): Promise<void> {
    await this.assertOn();
    const body = new ZodPipe(PatchWorkspaceReference).transform(rawBody ?? {});
    const row = await this.row(actor, projectId, refId);
    if (body.role && body.role !== row.role) await this.assertRoleFree(projectId, body.role);
    if (body.words) {
      await this.features.assertOn('mvx_ai_references');
      await this.setWords(row, body.role ?? (row.role as ReferenceRole), body.words);
    }
    if (body.retry) {
      if (row.analysis_status !== 'failed') {
        throw new ApiError('INVALID_STATE', { reason: 'reference_not_failed' });
      }
      await assertRightsStand(this.db, [row.rights_file_id]);
      await this.gateway.preflight(actor, 'reference_analysis');
    }
    const oneEach = await this.answersSources();
    await this.withLock(actor.userId, projectId, async (tx) => {
      if (body.role) {
        if (oneEach && body.role !== row.role)
          this.roleFree(
            await tx<{ role: string }[]>`
              SELECT role FROM workspace_references
               WHERE project_id = ${projectId} AND id <> ${refId} AND deleted_at IS NULL`,
            body.role,
          );
        await tx`UPDATE workspace_references SET role = ${body.role} WHERE id = ${refId}`;
      }
      if (body.retry) {
        await tx`
          UPDATE workspace_references SET analysis_status = 'pending', analysis = NULL, analysis_run_id = NULL
           WHERE id = ${refId} AND analysis_status = 'failed'`;
      }
    });
    if (body.retry) {
      try {
        await this.withLock(actor.userId, projectId, (tx) =>
          this.startIfIdle(tx, actor, projectId),
        );
      } catch (err) {
        await this.db.sql`
          UPDATE workspace_references SET analysis_status = 'failed'
           WHERE id = ${refId} AND analysis_status = 'pending'`;
        throw err;
      }
    }
  }

  /** AI-07: the sources are answered and the one-per-part rule holds only for a client that knows. */
  async answersSources(): Promise<boolean> {
    return (
      clientHasFeature(CLIENT_FEATURE.aiReferences) &&
      (await this.features.isOn('mvx_ai_references'))
    );
  }

  /** AI-07 (FR-2): one picture for each part, two for style. */
  private async assertRoleFree(projectId: string, role: ReferenceRole): Promise<void> {
    if (!(await this.answersSources())) return;
    const live = await this.list(projectId);
    this.roleFree(live, role);
  }

  private roleFree(live: readonly { role: string }[], role: ReferenceRole): void {
    if (live.filter((r) => r.role === role).length < referenceRoleLimit(role)) return;
    throw new ApiError('VALIDATION_FAILED', { issues: [{ path: '$.role', rule: 'role_taken' }] });
  }

  /**
   * AI-07 (FR-5): the member's words replace the reading's own for this role. Kept as the reading's
   * plain tags (letters only), so nothing typed reaches the instruction as a sentence.
   */
  private async setWords(row: ReferenceRow, role: ReferenceRole, words: string[]): Promise<void> {
    const analysis = ReferenceAnalysis.safeParse(json(row.analysis));
    if (row.analysis_status !== 'ready' || !analysis.success) {
      throw new ApiError('INVALID_STATE', { reason: 'reference_not_ready' });
    }
    const tags = referenceWordTags(role, words);
    const next =
      tags && canEditReferenceWords(role)
        ? ReferenceAnalysis.safeParse({
            ...analysis.data,
            [REFERENCE_WORDS_FIELD[role].field]: tags,
          })
        : null;
    if (
      !next?.success ||
      referenceAnalysisIssues({ items: [{ file_id: row.file_id, analysis: next.data }] }).length > 0
    ) {
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.words', rule: 'not_usable' }],
      });
    }
    await this.db.sql`
      UPDATE workspace_references SET analysis = ${JSON.stringify(next.data)}::jsonb
       WHERE id = ${row.id} AND analysis_status = 'ready' AND deleted_at IS NULL`;
  }

  private usable(userId: string, fileIds: string[]): Promise<Set<string>> {
    return usableAsReference(this.db, userId, fileIds);
  }

  /** `GET /ideas/:id/reference-rights`. */
  async ideaRights(actor: UserActor, ideaId: string): Promise<IdeaReferenceRights> {
    await this.features.assertOn('mvx_ai_references');
    const idea = await this.ideas.detail(actor, ideaId);
    const ok = await this.usable(actor.userId, [idea.image.file_id]);
    return ok.size > 0 ? { allowed: true } : { allowed: false, reason: 'not_allowed' };
  }

  private async ideaPicture(actor: UserActor, ideaId: string): Promise<SourcePicture> {
    const idea = await this.ideas.detail(actor, ideaId);
    const fileId = idea.image.file_id;
    if (!(await this.usable(actor.userId, [fileId])).has(fileId)) {
      throw new ApiError('FORBIDDEN', { reason: 'reference_rights' });
    }
    return { file_id: fileId, source: { kind: 'idea', id: ideaId } };
  }

  /** A picture the Design Library shows now, whose rights record allows Tatva AI use. */
  private async libraryPicture(itemId: string): Promise<SourcePicture> {
    await this.features.assertOn('design_collections');
    await this.features.assertOn('mvx_ai_designer_entry');
    const [item] = await this.db.sql<{ file_id: string }[]>`
      SELECT file_id FROM collection_items_visible WHERE item_id = ${itemId}`;
    if (!item) throw new ApiError('NOT_FOUND');
    // The rights record alone decides: a library picture is never the member's own upload.
    if (!(await usableAsReference(this.db, null, [item.file_id])).has(item.file_id)) {
      throw new ApiError('FORBIDDEN', { reason: 'reference_rights' });
    }
    return { file_id: item.file_id, source: { kind: 'collection_item', id: itemId } };
  }

  private async moodboardItem(actor: UserActor, elementId: string): Promise<SourcePicture> {
    const [el] = await this.db.sql<{ document_id: string }[]>`
      SELECT document_id FROM canvas_elements WHERE id = ${elementId} AND deleted_at IS NULL`;
    if (!el) throw new ApiError('NOT_FOUND');
    const picture = (await this.boardPictures(actor, el.document_id)).find(
      (p) => p.source.id === elementId,
    );
    if (!picture) throw new ApiError('NOT_FOUND');
    if (!(await this.usable(actor.userId, [picture.file_id])).has(picture.file_id)) {
      throw new ApiError('FORBIDDEN', { reason: 'reference_rights' });
    }
    return picture;
  }

  /**
   * The visible pictures of a moodboard its owner or an editor of its project may use, largest
   * first, then top to bottom and left to right (always the same order). 404 for anybody else.
   */
  private async boardPictures(actor: UserActor, documentId: string): Promise<SourcePicture[]> {
    const [doc] = await this.db.sql<{ role: 'owner' | 'editor' | 'viewer' | null }[]>`
      SELECT CASE WHEN d.owner_user_id = ${actor.userId} OR hp.owner_user_id = ${actor.userId}
                  THEN 'owner' ELSE m.role::text END AS role
        FROM canvas_documents d
        LEFT JOIN home_projects hp ON hp.id = d.project_id AND hp.deleted_at IS NULL
        LEFT JOIN project_members m
          ON m.project_id = hp.id AND m.user_id = ${actor.userId} AND m.status = 'active'
       WHERE d.id = ${documentId} AND d.deleted_at IS NULL`;
    if (!doc?.role || !projectRoleCan(doc.role, 'edit')) throw new ApiError('NOT_FOUND');
    const els = await this.db.sql<{ id: string; file_id: string }[]>`
      SELECT e.id, e.file_id FROM canvas_elements e
        LEFT JOIN canvas_elements p ON p.id = e.parent_id
       WHERE e.document_id = ${documentId} AND e.type = 'image' AND e.file_id IS NOT NULL
         AND e.deleted_at IS NULL AND NOT e.hidden AND NOT coalesce(p.hidden, false)
       ORDER BY e.w * e.h DESC, e.y, e.x, e.id`;
    return els.map((e) => ({
      file_id: e.file_id,
      source: { kind: 'moodboard_item', id: e.id, document_id: documentId },
    }));
  }

  /**
   * AI-07 (FR-3): up to three of the moodboard's largest pictures the member may use fill the free
   * places. Pressing again adds nothing that is already there; one press starts one reading.
   */
  async addFromMoodboard(actor: UserActor, projectId: string, rawBody: unknown): Promise<void> {
    await this.assertOn();
    await this.features.assertOn('mvx_ai_references');
    const body = new ZodPipe(AddMoodboardReferences).transform(rawBody ?? {});
    const all = await this.boardPictures(actor, body.document_id);
    const ok = await this.usable(
      actor.userId,
      all.map((p) => p.file_id),
    );
    const seen = new Set<string>();
    const pictures = all.filter((p) => {
      if (!ok.has(p.file_id) || seen.has(p.file_id)) return false;
      seen.add(p.file_id);
      return true;
    });
    if (pictures.length === 0) {
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.document_id', rule: 'no_usable_picture' }],
      });
    }
    const max = await this.maxReferences();
    const live = await this.list(projectId);
    const from = new Set(live.map((r) => sourceOf(r)?.id));
    const wanted = pictures.slice(0, Math.min(body.max_refs ?? max, max));
    const fresh = wanted.filter((p) => !from.has(p.source.id)).slice(0, max - live.length);
    const roles: string[] = live.map((r) => r.role);
    const picks = fresh.map((p) => {
      const role = MOODBOARD_REFERENCE_ROLES.find((r) => !roles.includes(r)) ?? 'style';
      roles.push(role);
      return { ...p, role };
    });
    if (picks.length > 0) await this.addPictures(actor, projectId, picks);
  }

  /** Copies the pictures into private `ai_reference` files, adds the rows, starts one reading. */
  private async addPictures(
    actor: UserActor,
    projectId: string,
    picks: (SourcePicture & { role: ReferenceRole })[],
  ): Promise<void> {
    for (const p of picks) if (picks.length === 1) await this.assertRoleFree(projectId, p.role);
    await this.gateway.preflight(actor, 'reference_analysis');
    const intake = await this.settings.get(SETTING.aiIntake.key, SETTING.aiIntake.schema);
    const max = await this.maxReferences();
    await this.gateway.assertWithinLimits(actor.userId, 'reference_analysis');
    // Everything that can refuse is asked before a picture is copied; the lock asks again.
    const room = (live: { source?: unknown; collection_item_id?: string | null }[]) => {
      if (live.length + picks.length > max) {
        throw new ApiError('VALIDATION_FAILED', {
          issues: [{ path: '$.source', rule: 'reference_limit', max }],
        });
      }
      const from = new Set(live.map((r) => sourceOf(r)?.id));
      if (picks.some((p) => from.has(p.source.id))) {
        throw new ApiError('VALIDATION_FAILED', {
          issues: [{ path: '$.source', rule: 'duplicate' }],
        });
      }
    };
    room(await this.list(projectId));
    const sources = await this.db.sql<
      {
        id: string;
        owner_user_id: string | null;
        width: number | null;
        height: number | null;
        mime: string;
        storage_key: string;
        variants: unknown;
      }[]
    >`
      SELECT id, owner_user_id, width, height, mime, storage_key, variants FROM files
       WHERE id = ANY (${pgArray(picks.map((p) => p.file_id))}::uuid[]) AND deleted_at IS NULL`;
    const copies: { id: string; key: string; mime: string; bytes: number; sha256: string }[] = [];
    const drop = () =>
      Promise.all(copies.map((c) => this.storage.remove(c.key).catch(() => undefined)));
    const inserted: string[] = [];
    const oneEach = picks.length === 1 && (await this.answersSources());
    try {
      for (const p of picks) {
        const f = sources.find((x) => x.id === p.file_id);
        if (!f) throw new ApiError('NOT_FOUND');
        if (Math.min(Number(f.width ?? 0), Number(f.height ?? 0)) < intake.min_edge) {
          throw new ApiError('VALIDATION_FAILED', {
            issues: [{ path: '$.source', rule: 'too_small', min: intake.min_edge }],
          });
        }
        const display = json<Record<string, string>>(f.variants)?.display;
        const mime = display ? 'image/jpeg' : f.mime;
        const bytes = await this.storage.read(display ?? f.storage_key, COPY_MAX_BYTES);
        const id = randomUUID();
        const key = `files/${id}/display.${mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'}`;
        await this.storage.write(key, bytes, mime);
        copies.push({
          id,
          key,
          mime,
          bytes: bytes.length,
          sha256: createHash('sha256').update(bytes).digest('hex'),
        });
      }
      await this.withLock(actor.userId, projectId, async (tx) => {
        const live = await tx<
          { source: unknown; collection_item_id: string | null; role: string }[]
        >`
          SELECT source, collection_item_id, role FROM workspace_references
           WHERE project_id = ${projectId} AND deleted_at IS NULL`;
        room(live);
        if (oneEach) this.roleFree(live, picks[0]!.role);
        for (const [i, p] of picks.entries()) {
          const c = copies[i]!;
          const f = sources.find((x) => x.id === p.file_id)!;
          const library = p.source.kind === 'collection_item';
          // Already checked and re-encoded once: the copy of a clean picture is clean.
          await tx`
            INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, sniffed_mime,
                               size_bytes, width, height, sha256, variants, scan_status,
                               moderation_status, exif_stripped, upload_completed_at)
            VALUES (${c.id}, ${actor.userId}, 'ai_reference', 'private', ${c.key}, ${c.mime}, ${c.mime},
                    ${c.bytes}, ${f.width}, ${f.height}, ${c.sha256},
                    ${JSON.stringify({ original: c.key, display: c.key, thumb: c.key })}::jsonb,
                    'clean', 'pending', true, now())`;
          const [row] = await tx<{ id: string }[]>`
            INSERT INTO workspace_references (project_id, user_id, file_id, role, source, collection_item_id,
                                              rights_file_id)
            VALUES (${projectId}, ${actor.userId}, ${c.id}, ${p.role},
                    ${library ? null : JSON.stringify(p.source)}::jsonb, ${library ? p.source.id : null},
                    ${library || f.owner_user_id !== actor.userId ? f.id : null})
            RETURNING id`;
          inserted.push(row!.id);
        }
      });
    } catch (err) {
      await drop();
      throw err;
    }
    try {
      await this.withLock(actor.userId, projectId, (tx) => this.startIfIdle(tx, actor, projectId));
    } catch (err) {
      // A refused reading leaves nothing behind: the rows, the files and the copies go.
      await this.db.sql`
        DELETE FROM workspace_references
         WHERE id = ANY (${pgArray(inserted)}::uuid[]) AND analysis_status = 'pending'`;
      await this.db.sql`
        DELETE FROM files WHERE id = ANY (${pgArray(copies.map((c) => c.id))}::uuid[])
           AND owner_user_id = ${actor.userId}`;
      await drop();
      throw err;
    }
  }

  /** `DELETE .../references/:refId`: the row and its picture are soft deleted at once (J-15 purges). */
  async remove(actor: UserActor, projectId: string, refId: string): Promise<void> {
    await this.assertOn();
    const row = await this.row(actor, projectId, refId);
    await this.db.sql.begin(async (tx) => {
      await tx`UPDATE workspace_references SET deleted_at = now() WHERE id = ${refId} AND deleted_at IS NULL`;
      await tx`
        UPDATE files SET deleted_at = coalesce(deleted_at, now())
         WHERE id = ${row.file_id} AND owner_user_id = ${actor.userId} AND purpose = 'ai_reference'`;
    });
  }

  private async row(actor: UserActor, projectId: string, refId: string): Promise<ReferenceRow> {
    const [row] = await this.db.sql<ReferenceRow[]>`
      SELECT id, file_id, role, analysis_status, analysis, created_at, rights_file_id
        FROM workspace_references
       WHERE id = ${refId} AND project_id = ${projectId} AND user_id = ${actor.userId}
         AND deleted_at IS NULL`;
    if (!row) throw new ApiError('NOT_FOUND');
    return row;
  }

  private withLock(
    userId: string,
    projectId: string,
    work: (tx: TransactionSql) => Promise<void>,
  ): Promise<void> {
    return this.db.sql
      .begin(async (tx) => {
        await tx`SELECT pg_advisory_xact_lock(hashtext(${referenceLockKey(userId)}))`;
        await tx`SELECT 1 FROM design_projects WHERE id = ${projectId} FOR UPDATE`;
        await work(tx);
      })
      .then(() => undefined);
  }

  /**
   * Inside the lock: when no open `reference_analysis` run of this member exists, starts one for
   * the project's pending rows (at most three) and marks them `analysing`. An open run claims them.
   */
  private async startIfIdle(tx: TransactionSql, actor: UserActor, projectId: string) {
    const open = await this.activeRun(tx, actor.userId);
    if (open && !open.closed) return;
    const pending = await tx<{ id: string; file_id: string; role: string }[]>`
      SELECT id, file_id, role FROM workspace_references
       WHERE project_id = ${projectId} AND deleted_at IS NULL AND analysis_status = 'pending'
       ORDER BY created_at LIMIT ${WORKSPACE_MAX_REFERENCES}`;
    if (pending.length === 0) return;
    if (open?.closed) await this.waitForEnd(tx, actor.userId);
    const { runId } = await this.gateway.createRun(actor, {
      capability: 'reference_analysis',
      inputFileIds: [],
      memberReferences: pending.map((p) => ({ file_id: p.file_id, role: p.role })),
      memberReferencesProjectId: projectId,
      params: { project_id: projectId },
      nonce: randomUUID(),
      priority: 'interactive',
    });
    await tx`
      UPDATE workspace_references SET analysis_status = 'analysing', analysis_run_id = ${runId}
       WHERE id = ANY (${pending.map((p) => p.id)}::uuid[])`;
    this.logger.log(
      JSON.stringify({
        event: 'workspace.reference_analysis',
        project_id: projectId,
        run_id: runId,
        n: pending.length,
      }),
    );
  }

  private async activeRun(
    tx: TransactionSql,
    userId: string,
  ): Promise<{ id: string; closed: boolean } | null> {
    const [r] = await tx<{ id: string; closed: boolean }[]>`
      SELECT id, coalesce((params->>'claims_closed')::boolean, false) AS closed FROM ai_runs
       WHERE user_id = ${userId} AND capability = 'reference_analysis'
         AND status IN ('queued', 'running', 'partial') AND deleted_at IS NULL
       LIMIT 1`;
    return r ?? null;
  }

  /** A run that closed its claims ends within moments; wait for it rather than leave a row behind. */
  private async waitForEnd(tx: TransactionSql, userId: string) {
    const until = Date.now() + this.closingWaitMs;
    while (Date.now() < until) {
      const open = await this.activeRun(tx, userId);
      if (!open) return;
      await new Promise((r) => setTimeout(r, CLOSING_STEP_MS));
    }
  }

  /**
   * ARD 08 (task 13): the project's ready references as spec entries with their frozen readings, in
   * role order, and which go to the image service as pictures: while the routed adapter takes more
   * pictures (`max_refs`, after any products) and never trains on inputs. The rest are words only.
   * `moodboards` (QA-03 FR-2): the moodboards those references came from, for the run's own record.
   */
  async forGeneration(
    projectId: string,
    preservation: string,
    productCount = 0,
  ): Promise<{
    references: SpecReference[];
    images: { file_id: string; role: string }[];
    asWords: number;
    moodboards: string[];
  }> {
    if (!(await this.features.isOn('ai_workspace_references'))) {
      return { references: [], images: [], asWords: 0, moodboards: [] };
    }
    const rows = (await this.list(projectId))
      .filter((r) => r.analysis_status === 'ready')
      .map((r) => ({ row: r, ref: toWorkspaceReference(r) }))
      .filter((x) => x.ref.analysis !== null && x.ref.analysis.refusal === null);
    await assertRightsStand(
      this.db,
      rows.map((x) => x.row.rights_file_id),
    );
    const from = rows.map((x) => json<SourcePicture['source']>(x.row.source)?.document_id);
    const moodboards = [...new Set(from.filter((d) => d !== undefined))].sort();
    const sorted = sortReferences(rows.map((x) => ({ ...x.ref, created_at: x.ref.created_at })));
    const features = await this.imageFeatures();
    let room =
      features && !features.trains_on_inputs ? Math.max(0, features.max_refs - productCount) : 0;
    const references: SpecReference[] = [];
    const images: { file_id: string; role: string }[] = [];
    let asWords = 0;
    for (const r of sorted) {
      if (!roleApplies(r.role, preservation)) {
        references.push({
          reference_id: r.id,
          role: r.role,
          file_id: r.file_id,
          analysis: r.analysis!,
          as_image: false,
        });
        continue;
      }
      const asImage = room > 0;
      if (asImage) {
        room -= 1;
        images.push({ file_id: r.file_id, role: r.role });
      } else asWords += 1;
      references.push({
        reference_id: r.id,
        role: r.role,
        file_id: r.file_id,
        analysis: r.analysis!,
        as_image: asImage,
      });
    }
    return { references, images, asWords, moodboards };
  }

  /**
   * QA-03 FR-2: the colours each of these moodboards shows now, by the rule the picker on the phone
   * and the web uses, read here and never taken from the request. A moodboard the member can no
   * longer open (deleted, or off its project) gives none.
   */
  async moodboardPalettes(
    actor: UserActor,
    documentIds: string[],
  ): Promise<{ document_id: string; colours: string[] }[]> {
    if (documentIds.length === 0) return [];
    const me = actor.userId;
    const docs = (await this.db.db.execute(sql`
      SELECT d.id FROM canvas_documents d
       WHERE d.id = ANY (${pgArray(documentIds)}::uuid[]) AND d.deleted_at IS NULL
         AND ((d.project_id IS NULL AND d.owner_user_id = ${me})
              OR d.project_id IN (${viewableProjects(me)}))
       ORDER BY d.id`)) as unknown as { id: string }[];
    if (docs.length === 0) return [];
    const swatches = await this.db.sql<{ document_id: string; hidden: boolean; props: unknown }[]>`
      SELECT document_id, hidden, props FROM canvas_elements
       WHERE document_id = ANY (${pgArray(docs.map((d) => d.id))}::uuid[]) AND type = 'swatch'
         AND deleted_at IS NULL
       ORDER BY z, id`;
    return docs.map((d) => ({
      document_id: d.id,
      colours: moodboardColours(
        swatches
          .filter((s) => s.document_id === d.id)
          .map((s) => ({
            type: 'swatch',
            hidden: s.hidden,
            props: json<Record<string, unknown>>(s.props) ?? {},
          })),
      ),
    }));
  }

  private async imageFeatures(): Promise<ProviderFeatures | null> {
    try {
      const [routes, providers] = await Promise.all([
        this.settings.get(SETTING.aiRoutes.key, SETTING.aiRoutes.schema),
        this.settings.get(SETTING.aiProviders.key, SETTING.aiProviders.schema),
      ]);
      return this.registry.resolve('room_redesign', routes, providers).primary.features;
    } catch {
      return null;
    }
  }
}
