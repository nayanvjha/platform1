import { Inject, Injectable } from '@nestjs/common';
import { scene } from '@tatva/core';
import {
  CanvasGenerated,
  CANVAS_PROPS,
  NEVER_SERVED_PURPOSES,
  type CanvasDocument,
  type CanvasDocumentCreate,
  type CanvasDocumentPatch,
  type CanvasDocumentFull,
  type CanvasElementNotice,
  type CanvasDocumentList,
  type CanvasElement,
  type CanvasImport,
  type CanvasCandidateSource,
  type CanvasImportCandidate,
  type CanvasImportList,
  type CanvasImportTab,
  type CanvasOp,
  type CanvasOpBatch,
  type CanvasOpResult,
  type ProjectRole,
  type RoomType,
  CLIENT_FEATURE,
} from '@tatva/contracts';
import { professionalPublicSql, type DbHandle } from '@tatva/db';
import { sql, type SQL } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { versionSeenNumberSql } from '../ai/version-seen-number';
import type { Tx } from '../../common/database/transaction';
import { clientHasFeature } from '../../common/request-context';
import { ApiError } from '../../common/errors/api-error';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { DB, STORAGE } from '../../infra/infra.module';
import type { Storage } from '@tatva/storage';
import { blockedBetween, type Runner } from '../conversations/conversation-views';
import {
  projectAccess,
  projectRoleCan,
  viewableProjects,
  type ProjectNeed,
} from '../projects/project-access';
import { planReachable } from '../plans/plan-access';
import { declaredAiOf, declaredAiOn } from '../files/declared-ai';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { briefElements, insertSceneElements } from './canvas-brief';
import { MEMBER_DOCUMENT } from './canvas-template-sql';

const iso = (v: string | Date) => new Date(v).toISOString().replace(/\.\d{3}Z$/, '.000Z');
/** MB-04: the fields that say where an item is; a locked item keeps them. */
const PLACE_FIELDS = ['x', 'y', 'w', 'h', 'rotation', 'parent_id'] as const;
/** W2.03: the parent of an imported picture is the frame imported with it (the first element). */
const IMPORT_FRAME = 'import:frame';
const json = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));

export interface DocRow {
  id: string;
  project_id: string | null;
  owner_user_id: string;
  title: string;
  kind: 'infinite' | 'board_a4';
  source_board_id: string | null;
  version: number;
  updated_at: string | Date;
  element_count: number;
}

export interface ElRow {
  id: string;
  type: CanvasElement['type'];
  parent_id: string | null;
  z: string | number;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  props: unknown;
  locked: boolean;
  hidden: boolean;
  version: number;
  file_id: string | null;
  field_versions: unknown;
  deleted_at: string | Date | null;
}

export const ELEMENT_COLUMNS = sql`id, type, parent_id, z, x, y, w, h, rotation, props, locked, hidden, version, file_id, field_versions, deleted_at`;

/**
 * G-13 (API_PLAN section 5, 09_CANVAS section 7): Creative Canvas documents. A document in a spine
 * project is reached through `projectAccess` (view to read, edit to write, owner to delete); a
 * document with no project is its owner's alone. Every element is a row; a write is a batch of ops
 * against the document version the client last saw, applied in one transaction under a row lock on
 * the document. A stale batch is merged field by field (`field_versions`); only the same field of the
 * same element written after `base_version` is a 409 CANVAS_VERSION_CONFLICT with those rows.
 */
@Injectable()
export class CanvasDocumentsService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly features: FeatureFlagsService,
    private readonly settings: SettingsService,
    private readonly idempotency: IdempotencyService,
    private readonly audit: AuditService,
    @Inject(STORAGE) private readonly storage: Storage,
  ) {}

  private get db() {
    return this.handle.db;
  }

  async assertOn(): Promise<void> {
    if (!(await this.features.isOn('canvas_web'))) throw new ApiError('FEATURE_OFF');
  }

  private limits() {
    return this.settings.get(SETTING.canvasLimits.key, SETTING.canvasLimits.schema);
  }

  /**
   * The document and the caller's role, or NOT_FOUND (deleted, a stranger, a role below `need`).
   * `invited` (MB-07) also lets in a professional asked to this one moodboard. Only what they were asked
   * for passes it: the page, its pictures and its comments, never the project around it.
   */
  async access(
    runner: Runner,
    me: string,
    id: string,
    need: ProjectNeed,
    lock = false,
    invited = false,
  ): Promise<{ doc: DocRow; role: ProjectRole; guest?: true }> {
    const [doc] = (await runner.execute(sql`
      SELECT d.id, d.project_id, d.owner_user_id, d.title, d.kind, d.source_board_id, d.version, d.updated_at,
             (SELECT count(*)::int FROM canvas_elements e WHERE e.document_id = d.id AND e.deleted_at IS NULL) AS element_count
        FROM canvas_documents d WHERE d.id = ${id} AND d.deleted_at IS NULL AND ${MEMBER_DOCUMENT}
        ${lock ? sql`FOR UPDATE OF d` : sql``}`)) as unknown as DocRow[];
    if (!doc) throw new ApiError('NOT_FOUND');
    if (doc.project_id) {
      try {
        const head = await projectAccess(runner, me, doc.project_id, need, {
          missing: 'NOT_FOUND',
        });
        return { doc, role: head.role };
      } catch {
        const role = invited ? await this.invitedRole(runner, me, doc) : null;
        if (role && projectRoleCan(role, need)) return { doc, role, guest: true };
        throw new ApiError('NOT_FOUND');
      }
    }
    if (doc.owner_user_id !== me || !projectRoleCan('owner', need)) throw new ApiError('NOT_FOUND');
    return { doc, role: 'owner' };
  }

  /** MB-07: the role of an open invitation. Taken back, run out or blocked either way: none, at once. */
  private async invitedRole(runner: Runner, me: string, doc: DocRow): Promise<ProjectRole | null> {
    if (!(await this.features.isOn('mvx_moodboard_notes'))) return null;
    if (!(await this.features.isOn('canvas_sharing'))) return null;
    const [s] = (await runner.execute(sql`
      SELECT s.role, s.created_by FROM canvas_shares s
        JOIN users u ON u.id = s.invitee_user_id AND u.deleted_at IS NULL
        JOIN home_projects hp ON hp.id = ${doc.project_id} AND hp.deleted_at IS NULL
        JOIN professionals pr ON pr.user_id = u.id
       WHERE s.document_id = ${doc.id} AND s.invitee_user_id = ${me}
         AND ${sql.raw(professionalPublicSql('pr', 'u'))}
         AND s.revoked_at IS NULL AND s.expires_at > now()`)) as unknown as {
      role: 'viewer' | 'commenter';
      created_by: string;
    }[];
    if (!s || (await blockedBetween(runner, me, s.created_by))) return null;
    return s.role;
  }

  private view(d: DocRow, role: ProjectRole): CanvasDocument {
    return {
      id: d.id,
      project_id: d.project_id,
      title: d.title,
      kind: d.kind,
      source_board_id: d.source_board_id,
      version: d.version,
      // W0.03: a project's professional edits a canvas as an editor (the canvas roles are unchanged).
      role: role === 'professional' ? 'editor' : role,
      element_count: Number(d.element_count ?? 0),
      updated_at: iso(d.updated_at),
    };
  }

  element(r: ElRow): CanvasElement {
    return {
      id: r.id,
      type: r.type,
      parent_id: r.parent_id,
      z: Number(r.z),
      x: r.x,
      y: r.y,
      w: r.w,
      h: r.h,
      rotation: Number(r.rotation),
      props: json<Record<string, unknown>>(r.props) ?? {},
      locked: r.locked,
      // Only when true, so responses for shown elements stay as they were.
      ...(r.hidden ? { hidden: true } : {}),
      version: r.version,
      file_id: r.file_id,
    };
  }

  async list(actor: UserActor): Promise<CanvasDocumentList> {
    await this.assertOn();
    const me = actor.userId;
    const rows = (await this.db.execute(sql`
      SELECT d.id, d.project_id, d.owner_user_id, d.title, d.kind, d.source_board_id, d.version, d.updated_at,
             (SELECT count(*)::int FROM canvas_elements e WHERE e.document_id = d.id AND e.deleted_at IS NULL) AS element_count,
             CASE WHEN d.owner_user_id = ${me} OR hp.owner_user_id = ${me} THEN 'owner' ELSE m.role END AS role
        FROM canvas_documents d
        LEFT JOIN home_projects hp ON hp.id = d.project_id
        LEFT JOIN project_members m ON m.project_id = d.project_id AND m.user_id = ${me} AND m.status = 'active'
       WHERE d.deleted_at IS NULL AND ${MEMBER_DOCUMENT}
         AND ((d.project_id IS NULL AND d.owner_user_id = ${me}) OR d.project_id IN (${viewableProjects(me)}))
       ORDER BY d.updated_at DESC, d.id DESC
       LIMIT 200`)) as unknown as (DocRow & { role: ProjectRole })[];
    return { data: rows.map((r) => this.view(r, r.role)) };
  }

  /**
   * A new canvas in a home project. `start` (SMC-02) puts elements in it in the same transaction, for a
   * request whose idempotency `scope` and `body` are its own.
   */
  async create(
    actor: UserActor,
    body: CanvasDocumentCreate,
    key: string | undefined,
    start?: { scope: string; body: unknown; fill: (tx: Tx, documentId: string) => Promise<void> },
  ) {
    await this.assertOn();
    return this.db.transaction(async (tx) => {
      if (body.home_project_id) {
        const head = await projectAccess(tx, actor.userId, body.home_project_id, 'edit', {
          lock: true,
        });
        if (head.archived) throw new ApiError('PROJECT_ARCHIVED');
      }
      return this.idempotency.run(
        tx,
        {
          userId: actor.userId,
          scope: start?.scope ?? 'POST /canvas/documents',
          key,
          body: start?.body ?? body,
        },
        async () => {
          const [d] = (await tx.execute(sql`
            INSERT INTO canvas_documents (project_id, owner_user_id, title)
            VALUES (${body.home_project_id ?? null}, ${actor.userId}, ${body.title}) RETURNING id`)) as unknown as {
            id: string;
          }[];
          if (body.home_project_id) {
            await tx.execute(sql`
              INSERT INTO project_assets (project_id, kind, canvas_document_id, title, source_kind, provenance, added_by)
              VALUES (${body.home_project_id}, 'canvas_document', ${d!.id}, ${body.title}, 'canvas',
                      '{"origin":"canvas","linked_by":"member"}'::jsonb, ${actor.userId})
              ON CONFLICT DO NOTHING`);
          }
          // MB-02: a starting brief writes its label and swatches (ignored while the switch is off).
          if (body.brief && (await this.features.isOn('mvx_moodboard_brief')))
            await insertSceneElements(
              tx,
              d!.id,
              briefElements(body.brief, randomUUID),
              actor.userId,
            );
          await start?.fill(tx, d!.id);
          const { doc, role } = await this.access(tx, actor.userId, d!.id, 'view');
          return {
            status: 201,
            resourceType: 'canvas_document',
            resourceId: d!.id,
            body: this.view(doc, role),
          };
        },
        async (_t, id) => {
          const { doc, role } = await this.access(tx, actor.userId, id, 'view');
          return this.view(doc, role);
        },
      );
    });
  }

  /** The live elements of a document, bottom first. The caller has checked who may read it. */
  async elementsOf(runner: Runner, id: string): Promise<CanvasElement[]> {
    const rows = (await runner.execute(sql`
      SELECT ${ELEMENT_COLUMNS} FROM canvas_elements
       WHERE document_id = ${id} AND deleted_at IS NULL ORDER BY z, id`)) as unknown as ElRow[];
    return rows.map((r) => this.element(r));
  }

  /**
   * SMC-02: an independent copy of one document's elements in another, empty one. Every element gets
   * a new id and nothing points back; credits and marks are copied as they are. The elements were
   * checked when they were first written, and the caller has checked the rights to copy them.
   */
  async copyElements(tx: Tx, from: string, to: string, createdBy: string): Promise<void> {
    const sc = scene.sceneFrom(
      (await this.elementsOf(tx, from)).map(({ file_id: _file, ...e }) => e),
    );
    const top = scene.childrenOf(sc, null).map((e) => e.id);
    const ops = scene.pasteOps(scene.copyToClipboard(sc, top), randomUUID, 0, 0);
    const made = ops.flatMap((o) =>
      o.op === 'create'
        ? [
            {
              ...o.element,
              hidden: o.element.hidden ?? false,
              file_id: typeof o.element.props.file_id === 'string' ? o.element.props.file_id : null,
            },
          ]
        : [],
    );
    if (!made.length) return;
    await tx.execute(sql`
      INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, rotation, props, file_id, locked,
                                   hidden, created_by)
      SELECT x.id, ${to}, x.parent_id, x.type, x.z, x.x, x.y, x.w, x.h, x.rotation, x.props, x.file_id, x.locked,
             x.hidden, ${createdBy}
        FROM jsonb_to_recordset(${JSON.stringify(made)}::jsonb) AS x(
             id uuid, parent_id uuid, type text, z numeric, x float8, y float8, w float8, h float8, rotation real,
             props jsonb, file_id uuid, locked boolean, hidden boolean)`);
  }

  /** SMC-02: a board item as the one element it becomes on this canvas, under the import rights table. */
  boardItemElement(actor: UserActor, doc: DocRow, itemId: string, parentId: string) {
    return this.resolveImport(actor, doc, {
      source: 'board_item',
      item_id: itemId,
      x: 0,
      y: 0,
      parent_id: parentId,
    });
  }

  async get(actor: UserActor, id: string): Promise<CanvasDocumentFull> {
    await this.assertOn();
    const { doc, role, guest } = await this.access(this.db, actor.userId, id, 'view', false, true);
    const all = (await this.db.execute(sql`
      SELECT ${ELEMENT_COLUMNS} FROM canvas_elements WHERE document_id = ${id} AND deleted_at IS NULL ORDER BY z, id`)) as unknown as ElRow[];
    if (guest) {
      const elements = shownToGuest(all).map((r) => forGuest(this.element(r)));
      return {
        document: this.view({ ...doc, project_id: null, element_count: elements.length }, role),
        elements,
      };
    }
    const notices = (await this.db.execute(sql`
      SELECT e.id AS element_id,
             CASE WHEN p.status = 'retired' THEN 'product_retired' ELSE 'picture_withdrawn' END AS reason
        FROM canvas_elements e
        JOIN catalogue_products p ON p.id = (e.props->>'product_id')::uuid
       WHERE e.document_id = ${id} AND e.deleted_at IS NULL AND e.type = 'product'
         AND (e.props->>'product_id') ~ '^[0-9a-f-]{36}$'
         AND (p.status = 'retired'
              OR ((e.props->>'file_id') IS NOT NULL AND NOT EXISTS (
                    SELECT 1 FROM catalogue_product_images pi
                      JOIN catalogue_source_permissions sp ON sp.id = pi.permission_id
                     WHERE pi.product_id = p.id AND pi.file_id::text = e.props->>'file_id'
                       AND sp.allow_display AND sp.revoked_at IS NULL
                       AND (sp.expires_on IS NULL OR sp.expires_on >= current_date))))
       ORDER BY e.id`)) as unknown as CanvasElementNotice[];
    const elements = all.map((r) => this.element(r));
    notices.push(...(await this.sourcesGone(id)));
    return {
      document: this.view(doc, role),
      elements,
      ...(notices.length ? { notices } : {}),
      ...(await this.declared(elements)),
    };
  }

  /** MB-03 FR-8: items whose saved idea or project picture is gone. The items themselves stay. */
  private async sourcesGone(id: string): Promise<CanvasElementNotice[]> {
    if (!clientHasFeature(CLIENT_FEATURE.sourceRemoved)) return [];
    if (!(await this.features.isOn('mvx_moodboard_imports'))) return [];
    return (await this.db.execute(sql`
      SELECT e.id AS element_id, 'source_removed' AS reason
        FROM canvas_elements e
       WHERE e.document_id = ${id} AND e.deleted_at IS NULL
         AND ((e.props->'source'->>'kind' = 'board_item' AND NOT EXISTS (
                SELECT 1 FROM board_items i JOIN boards b ON b.id = i.board_id AND b.deleted_at IS NULL
                 WHERE i.id::text = e.props->'source'->>'id'))
           OR (e.props->'source'->>'kind' = 'project_asset' AND NOT EXISTS (
                SELECT 1 FROM project_assets a
                 WHERE a.id::text = e.props->'source'->>'id' AND a.deleted_at IS NULL)))
       ORDER BY e.id`)) as unknown as CanvasElementNotice[];
  }

  /** SMC-07 C: which of this canvas's pictures say in their own file that AI was used. */
  private async declared(
    elements: readonly CanvasElement[],
  ): Promise<Pick<CanvasDocumentFull, 'declared_ai'>> {
    if (!clientHasFeature(CLIENT_FEATURE.declaredAi) || !(await declaredAiOn(this.settings)))
      return {};
    const found = await declaredAiOf(
      this.handle,
      elements.flatMap((e) => (e.file_id ? [e.file_id] : [])),
    );
    return { declared_ai: [...found].map(([file_id, value]) => ({ file_id, value })) };
  }

  /**
   * Rename, and (Scenario 2 W2.01) move a canvas into a home project in one transaction. Moving needs
   * the canvas owner who may edit the project (403 otherwise; 404 for a project that is not there,
   * 409 for an archived one). The move lists the canvas in the project's assets and, with
   * provenance `canvas_import`, every catalogue product already placed on it (AC-12).
   */
  async patch(actor: UserActor, id: string, body: CanvasDocumentPatch): Promise<CanvasDocument> {
    await this.assertOn();
    const me = actor.userId;
    return this.db.transaction(async (tx) => {
      const { doc } = await this.access(tx, me, id, 'edit', true);
      if (body.home_project_id && body.home_project_id !== doc.project_id) {
        if (doc.owner_user_id !== me) throw new ApiError('FORBIDDEN');
        const [exists] = (await tx.execute(sql`
          SELECT id FROM home_projects WHERE id = ${body.home_project_id} AND deleted_at IS NULL`)) as unknown as {
          id: string;
        }[];
        if (!exists) throw new ApiError('NOT_FOUND');
        let head: Awaited<ReturnType<typeof projectAccess>>;
        try {
          head = await projectAccess(tx, me, body.home_project_id, 'view', { lock: true });
        } catch {
          throw new ApiError('NOT_FOUND');
        }
        if (head.role !== 'owner' && head.role !== 'editor' && head.role !== 'professional')
          throw new ApiError('FORBIDDEN');
        if (head.archived) throw new ApiError('PROJECT_ARCHIVED');
        const title = body.title ?? doc.title;
        await tx.execute(
          sql`UPDATE canvas_documents SET project_id = ${body.home_project_id} WHERE id = ${id}`,
        );
        await tx.execute(sql`
          UPDATE project_assets SET deleted_at = now()
           WHERE canvas_document_id = ${id} AND deleted_at IS NULL AND project_id <> ${body.home_project_id}`);
        await tx.execute(sql`
          INSERT INTO project_assets (project_id, kind, canvas_document_id, title, source_kind, provenance, added_by)
          VALUES (${body.home_project_id}, 'canvas_document', ${id}, ${title}, 'canvas',
                  '{"origin":"canvas","linked_by":"member"}'::jsonb, ${me})
          ON CONFLICT DO NOTHING`);
        await tx.execute(sql`
          INSERT INTO project_assets (project_id, kind, catalogue_product_id, source_kind, provenance, added_by)
          SELECT DISTINCT ${body.home_project_id}::uuid, 'product', (e.props->>'product_id')::uuid, 'catalogue',
                 ${JSON.stringify({ origin: 'canvas_import', canvas_document_id: id, linked_by: 'member' })}::jsonb,
                 ${me}::uuid
            FROM canvas_elements e
            JOIN catalogue_products p ON p.id = (e.props->>'product_id')::uuid
           WHERE e.document_id = ${id} AND e.deleted_at IS NULL
             AND (e.props->>'product_id') ~ '^[0-9a-f-]{36}$'
          ON CONFLICT DO NOTHING`);
      }
      if (body.title !== undefined) {
        await tx.execute(sql`UPDATE canvas_documents SET title = ${body.title} WHERE id = ${id}`);
        await tx.execute(
          sql`UPDATE project_assets SET title = ${body.title} WHERE canvas_document_id = ${id} AND deleted_at IS NULL`,
        );
      }
      const after = await this.access(tx, me, id, 'view');
      return this.view(after.doc, after.role);
    });
  }

  async remove(actor: UserActor, id: string): Promise<void> {
    await this.assertOn();
    await this.db.transaction(async (tx) => {
      await this.access(tx, actor.userId, id, 'owner', true);
      await tx.execute(sql`UPDATE canvas_documents SET deleted_at = now() WHERE id = ${id}`);
      await tx.execute(
        sql`UPDATE project_assets SET deleted_at = now() WHERE canvas_document_id = ${id} AND deleted_at IS NULL`,
      );
    });
  }

  /** Props checked per type and size (16 KB, `canvas.limits.props_bytes`). */
  private checkProps(
    type: CanvasElement['type'],
    props: Record<string, unknown>,
    maxBytes: number,
  ) {
    const parsed = CANVAS_PROPS[type].safeParse(props);
    if (!parsed.success)
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.props', rule: `props_${type}` }],
      });
    if (Buffer.byteLength(JSON.stringify(props)) > maxBytes)
      throw new ApiError('CANVAS_LIMIT_REACHED', { limit: maxBytes, what: 'props_bytes' });
  }

  /** A picture an element may show: the caller's own clean file, or a file of an asset in the document's project. */
  async checkFile(
    tx: Tx,
    me: string,
    doc: DocRow,
    fileId: string,
    trusted?: ReadonlySet<string>,
  ): Promise<void> {
    if (trusted?.has(fileId)) return;
    const projectId = doc.project_id;
    // G-14: a picture already on this document (copy, paste, duplicate) may be placed again.
    const [ok] = (await tx.execute(sql`
      SELECT 1 FROM files f
       WHERE f.id = ${fileId} AND f.deleted_at IS NULL
         AND (f.owner_user_id = ${me}
              OR EXISTS (SELECT 1 FROM canvas_elements e WHERE e.document_id = ${doc.id} AND e.file_id = f.id AND e.deleted_at IS NULL)
              OR (${projectId}::uuid IS NOT NULL AND EXISTS (
                    SELECT 1 FROM project_assets a WHERE a.project_id = ${projectId} AND a.deleted_at IS NULL AND a.file_id = f.id)))`)) as unknown as unknown[];
    if (!ok) throw new ApiError('NOT_FOUND');
  }

  async applyBatch(
    actor: UserActor,
    id: string,
    batch: CanvasOpBatch,
    trusted?: ReadonlySet<string>,
    /** `locks: false` for the live service only: its ops are a difference, not what each person did. */
    options: { locks?: boolean } = {},
  ): Promise<CanvasOpResult> {
    await this.assertOn();
    const limits = await this.limits();
    if (batch.ops.length > limits.ops_per_batch)
      throw new ApiError('CANVAS_LIMIT_REACHED', {
        limit: limits.ops_per_batch,
        what: 'ops_per_batch',
      });
    const pages = await this.features.isOn('smc_templates');
    const locks = options.locks !== false && (await this.features.isOn('mvx_moodboard_editing'));
    return this.db.transaction(async (tx) => {
      const { doc, role } = await this.access(tx, actor.userId, id, 'edit', true);
      if (batch.base_version > doc.version)
        throw new ApiError('VALIDATION_FAILED', {
          issues: [{ path: '$.base_version', rule: 'ahead_of_server' }],
        });
      const touched = [...new Set(batch.ops.map((o) => (o.op === 'create' ? o.element.id : o.id)))];
      const rows = (await tx.execute(sql`
        SELECT ${ELEMENT_COLUMNS} FROM canvas_elements
         WHERE document_id = ${id} AND id IN (SELECT jsonb_array_elements_text(${JSON.stringify(touched)}::jsonb)::uuid)`)) as unknown as ElRow[];
      const byId = new Map(rows.map((r) => [r.id, r]));
      // Field merge: which fields of the touched elements were written after the client's version.
      const changedSince = new Map<string, Set<string>>();
      for (const r of rows) {
        const fv = json<Record<string, number>>(r.field_versions) ?? {};
        const changed = new Set(
          Object.entries(fv)
            .filter(([, v]) => v > batch.base_version)
            .map(([k]) => k),
        );
        if (changed.size) changedSince.set(r.id, changed);
      }
      const clash = scene.conflicts(batch.ops, changedSince);
      if (clash.length) {
        throw new ApiError('CANVAS_VERSION_CONFLICT', {
          version: doc.version,
          conflicts: clash,
          elements: clash
            .map((c) => byId.get(c.id))
            .filter((r): r is ElRow => !!r && !r.deleted_at)
            .map((r) => this.element(r)),
        });
      }
      const next = doc.version + 1;
      const creates = batch.ops.filter((o) => o.op === 'create').length;
      if (Number(doc.element_count) + creates > limits.elements_per_document)
        throw new ApiError('CANVAS_LIMIT_REACHED', {
          limit: limits.elements_per_document,
          what: 'elements_per_document',
        });
      let deletedByEditor = 0;
      for (const o of batch.ops) {
        if (locks) this.checkUnlocked(o, byId, doc.version);
        await this.applyOne(
          tx,
          actor.userId,
          doc,
          pages ? o : withoutPages(o, byId),
          next,
          limits.props_bytes,
          byId,
          () => (deletedByEditor += 1),
          trusted,
        );
      }
      await tx.execute(sql`UPDATE canvas_documents SET version = ${next} WHERE id = ${id}`);
      if (deletedByEditor && role !== 'owner') {
        await this.audit.write(tx, {
          actor: { actorType: 'user', actorId: actor.userId },
          action: 'canvas.elements_delete',
          entityType: 'canvas_document',
          entityId: id,
          after: { deleted: deletedByEditor, version: next },
        });
      }
      const after = (await tx.execute(sql`
        SELECT ${ELEMENT_COLUMNS} FROM canvas_elements
         WHERE document_id = ${id} AND deleted_at IS NULL
           AND id IN (SELECT jsonb_array_elements_text(${JSON.stringify(touched)}::jsonb)::uuid)`)) as unknown as ElRow[];
      return {
        version: next,
        merged: batch.base_version < doc.version,
        elements: after.map((r) => this.element(r)),
      };
    });
  }

  /**
   * MB-04 (`mvx_moodboard_editing`): a locked item stays where it is for everyone. An op that would
   * move, resize, turn or re-parent it is refused; unlocking it, alone or earlier in the same batch,
   * is always allowed. The answer is the ordinary version conflict, naming the fields and carrying the
   * item as it is, because every installed app already knows how to take that back; `reason: 'locked'`
   * lets a newer one say why.
   */
  private checkUnlocked(o: CanvasOp, byId: Map<string, ElRow>, version: number): void {
    if (o.op !== 'update') return;
    const row = byId.get(o.id);
    if (!row || row.deleted_at) return;
    const moved = PLACE_FIELDS.filter((f) => {
      const next = o.fields[f];
      return next !== undefined && next !== row[f];
    });
    if (row.locked && o.fields.locked !== false && moved.length)
      throw new ApiError('CANVAS_VERSION_CONFLICT', {
        version,
        conflicts: moved.map((field) => ({ id: o.id, field })),
        elements: [this.element(row)],
        reason: 'locked',
        element_id: o.id,
      });
    // The rows were read once, before the batch: what this op changes counts for the next one.
    const { x, y, w, h, rotation, parent_id, locked } = o.fields;
    byId.set(o.id, {
      ...row,
      x: x ?? row.x,
      y: y ?? row.y,
      w: w ?? row.w,
      h: h ?? row.h,
      rotation: rotation ?? row.rotation,
      parent_id: parent_id === undefined ? row.parent_id : parent_id,
      locked: locked ?? row.locked,
    });
  }

  /** What an edit, or an undo that brings the element back, may never change. */
  private checkLocks(np: Record<string, unknown>, row: ElRow): void {
    const fileId = np.file_id;
    // G-14: an imported credit is locked; the picture's owner keeps their name on it.
    const op = json<Record<string, unknown>>(row.props) ?? {};
    // W2.03: the generated marker cannot be set, changed or cleared by an edit.
    if (JSON.stringify(np.generated ?? null) !== JSON.stringify(op.generated ?? null))
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.ops', rule: 'generated_locked' }],
      });
    // MB-09 (AI-Q10): the Tatva AI mark of a picture, or of a suggestion taken, stays with it.
    if (
      (op.made_with_ai === true && np.made_with_ai !== true && fileId === row.file_id) ||
      (op.suggested !== undefined && np.suggested !== op.suggested)
    )
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.ops', rule: 'tatva_ai_mark_locked' }],
      });
    if (
      op.credit_locked === true &&
      (np.credit !== op.credit ||
        np.credit_locked !== true ||
        (typeof fileId === 'string' && fileId !== row.file_id))
    )
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.ops', rule: 'credit_locked' }],
      });
  }

  private async applyOne(
    tx: Tx,
    me: string,
    doc: DocRow,
    o: CanvasOp,
    next: number,
    maxBytes: number,
    byId: Map<string, ElRow>,
    onDelete: () => void,
    trusted?: ReadonlySet<string>,
  ): Promise<void> {
    const fv = (fields: string[]) =>
      JSON.stringify(Object.fromEntries(fields.map((f) => [f, next])));
    const parentOk = async (parent: string | null) => {
      if (!parent) return;
      const [p] = (await tx.execute(sql`
        SELECT type FROM canvas_elements WHERE id = ${parent} AND document_id = ${doc.id} AND deleted_at IS NULL`)) as unknown as {
        type: string;
      }[];
      if (!p || (p.type !== 'group' && p.type !== 'frame'))
        throw new ApiError('VALIDATION_FAILED', {
          issues: [{ path: '$.ops', rule: 'bad_parent' }],
        });
    };
    if (o.op === 'create') {
      const e = o.element;
      const was = byId.get(e.id);
      // Undoing a delete sends the element back under its own id. Only one deleted here may return.
      if (was && (!was.deleted_at || was.type !== e.type))
        throw new ApiError('VALIDATION_FAILED', {
          issues: [{ path: '$.ops', rule: 'element_exists' }],
        });
      this.checkProps(e.type, e.props, maxBytes);
      const written = [
        'parent_id',
        'z',
        'x',
        'y',
        'w',
        'h',
        'rotation',
        'props',
        'locked',
        'hidden',
      ];
      await parentOk(e.parent_id);
      const fileId = typeof e.props.file_id === 'string' ? e.props.file_id : null;
      if (was) {
        this.checkLocks(e.props, was);
        // The picture it already had comes back with it, whoever placed it, unless its owner has
        // removed it or their account since: an undo never brings an erased picture back.
        if (fileId && fileId !== was.file_id) await this.checkFile(tx, me, doc, fileId, trusted);
        else if (fileId) {
          const [kept] = (await tx.execute(
            sql`SELECT 1 FROM files WHERE id = ${fileId} AND deleted_at IS NULL FOR SHARE`,
          )) as unknown as unknown[];
          if (!kept)
            throw new ApiError('NOT_FOUND', { element_id: e.id, reason: 'picture_removed' });
        }
        const [back] = (await tx.execute(sql`
          UPDATE canvas_elements
             SET deleted_at = NULL, parent_id = ${e.parent_id}, z = ${e.z}, x = ${e.x}, y = ${e.y}, w = ${e.w},
                 h = ${e.h}, rotation = ${e.rotation}, props = ${JSON.stringify(e.props)}::jsonb, file_id = ${fileId},
                 locked = ${e.locked}, hidden = ${e.hidden ?? false}, version = version + 1,
                 field_versions = ${fv(written)}::jsonb
           WHERE id = ${e.id} AND document_id = ${doc.id}
       RETURNING ${ELEMENT_COLUMNS}`)) as unknown as ElRow[];
        byId.set(e.id, back!);
        return;
      }
      if (e.props.generated !== undefined) await this.checkGenerated(tx, doc, e.props);
      if (fileId) await this.checkFile(tx, me, doc, fileId, trusted);
      const [made] = (await tx.execute(sql`
        INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, rotation, props, file_id, locked,
                                     hidden, field_versions, created_by)
        VALUES (${e.id}, ${doc.id}, ${e.parent_id}, ${e.type}, ${e.z}, ${e.x}, ${e.y}, ${e.w}, ${e.h}, ${e.rotation},
                ${JSON.stringify(e.props)}::jsonb, ${fileId}, ${e.locked},
                ${e.hidden ?? false},
                ${fv(written)}::jsonb, ${me})
     RETURNING ${ELEMENT_COLUMNS}`)) as unknown as ElRow[];
      byId.set(e.id, made!);
      return;
    }
    const row = byId.get(o.id);
    if (!row || row.deleted_at) throw new ApiError('NOT_FOUND', { element_id: o.id });
    if (o.op === 'delete') {
      const gone = (await tx.execute(sql`
        WITH RECURSIVE sub AS (
          SELECT id FROM canvas_elements WHERE id = ${o.id}
          UNION ALL SELECT c.id FROM canvas_elements c JOIN sub ON c.parent_id = sub.id)
        UPDATE canvas_elements SET deleted_at = now(), version = version + 1,
               field_versions = field_versions || ${fv(['*'])}::jsonb
         WHERE id IN (SELECT id FROM sub) AND deleted_at IS NULL
     RETURNING ${ELEMENT_COLUMNS}`)) as unknown as ElRow[];
      for (const g of gone) byId.set(g.id, g);
      onDelete();
      return;
    }
    const fields: Record<string, unknown> = o.op === 'reorder' ? { z: o.z } : o.fields;
    if ('props' in fields) {
      this.checkProps(row.type, fields.props as Record<string, unknown>, maxBytes);
      const np = fields.props as Record<string, unknown>;
      const fileId = np.file_id;
      if (typeof fileId === 'string' && fileId !== row.file_id)
        await this.checkFile(tx, me, doc, fileId, trusted);
      this.checkLocks(np, row);
    }
    if ('parent_id' in fields) {
      await parentOk(fields.parent_id as string | null);
      if (fields.parent_id) {
        const [cycle] = (await tx.execute(sql`
          WITH RECURSIVE up AS (
            SELECT id, parent_id FROM canvas_elements WHERE id = ${fields.parent_id as string}
            UNION ALL SELECT c.id, c.parent_id FROM canvas_elements c JOIN up ON c.id = up.parent_id)
          SELECT 1 FROM up WHERE id = ${o.id} LIMIT 1`)) as unknown as unknown[];
        if (cycle)
          throw new ApiError('VALIDATION_FAILED', { issues: [{ path: '$.ops', rule: 'cycle' }] });
      }
    }
    const sets: SQL[] = [];
    for (const [k, v] of Object.entries(fields)) {
      if (k === 'props') {
        sets.push(sql`props = ${JSON.stringify(v)}::jsonb`);
        const fid = (v as Record<string, unknown>).file_id;
        if (typeof fid === 'string' || fid === null) sets.push(sql`file_id = ${fid}`);
      } else if (
        ['parent_id', 'z', 'x', 'y', 'w', 'h', 'rotation', 'locked', 'hidden'].includes(k)
      ) {
        sets.push(sql`${sql.identifier(k)} = ${v as string | number | boolean | null}`);
      }
    }
    sets.push(sql`version = version + 1`);
    sets.push(sql`field_versions = field_versions || ${fv(Object.keys(fields))}::jsonb`);
    await tx.execute(sql`UPDATE canvas_elements SET ${sql.join(sets, sql`, `)} WHERE id = ${o.id}`);
  }

  /** G-14: the interior sources need their own switch on top of the canvas. */
  private async assertInteriorOn(): Promise<void> {
    if (!(await this.features.isOn('canvas_interior_tools'))) throw new ApiError('FEATURE_OFF');
  }

  private async fileSize(fileId: string): Promise<{ w: number; h: number }> {
    const [f] = (await this.db.execute(
      sql`SELECT width, height FROM files WHERE id = ${fileId} AND deleted_at IS NULL`,
    )) as unknown as { width: number | null; height: number | null }[];
    if (!f) throw new ApiError('NOT_FOUND');
    return { w: f.width ?? 400, h: f.height ?? 300 };
  }

  /**
   * Scenario 2 W2.03: the generated marker of a room picture output, from the run's own facts: the
   * output belongs to a `board_room_image` run for this document and has a file. Null otherwise.
   */
  async generatedMarker(
    exec: Pick<Tx, 'execute'>,
    documentId: string,
    outputId: string,
  ): Promise<{ marker: CanvasGenerated; file_id: string } | null> {
    const [r] = (await exec.execute(sql`
      SELECT o.id, o.file_id, o.checks, r.id AS run_id, r.params
        FROM ai_run_outputs o JOIN ai_runs r ON r.id = o.run_id
       WHERE o.id = ${outputId} AND o.file_id IS NOT NULL AND r.deleted_at IS NULL
         AND r.capability = 'image_generate'
         AND r.params @> ${JSON.stringify({ kind: 'board_room_image', document_id: documentId })}::jsonb`)) as unknown as {
      id: string;
      file_id: string;
      checks: unknown;
      run_id: string;
      params: unknown;
    }[];
    if (!r) return null;
    const p = json<Record<string, unknown>>(r.params) ?? {};
    const parsed = CanvasGenerated.safeParse({
      ai_run_output_id: r.id,
      run_id: r.run_id,
      brief_run_id: p.brief_run_id,
      brief_version: p.brief_version,
      element_ids: Array.isArray(p.element_ids) ? p.element_ids.slice(0, 50) : [],
      copied_reference: json<{ copied_reference?: boolean }>(r.checks)?.copied_reference === true,
    });
    return parsed.success ? { marker: parsed.data, file_id: r.file_id } : null;
  }

  /** A create carrying a generated marker (import, paste, duplicate) must match the run's facts. */
  private async checkGenerated(tx: Tx, doc: DocRow, props: Record<string, unknown>): Promise<void> {
    const claimed = props.generated as { ai_run_output_id?: unknown } | undefined;
    const g =
      typeof claimed?.ai_run_output_id === 'string'
        ? await this.generatedMarker(tx, doc.id, claimed.ai_run_output_id)
        : null;
    if (
      !g ||
      JSON.stringify(g.marker) !== JSON.stringify(claimed) ||
      (props.file_id !== undefined && props.file_id !== g.file_id)
    )
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.ops', rule: 'generated_locked' }],
      });
  }

  /**
   * One source resolved to the elements it places, under the G-14 rights table (09_CANVAS section 5):
   * collections need a live collection and a displayable licence, and carry a locked credit; Studio
   * versions need their owner (or the document's project); uploads are the caller's own; the catalogue
   * shows only pictures under a live display permission and never a price; plans need their owner or an
   * active member; project assets come through the document's project; boards need their owner.
   */
  async resolveImport(
    actor: UserActor,
    doc: DocRow,
    body: CanvasImport,
  ): Promise<{
    elements: Omit<CanvasElement, 'id' | 'z' | 'file_id' | 'version'>[];
    trusted: string[];
  }> {
    const me = actor.userId;
    const at = {
      x: body.x,
      y: body.y,
      parent_id: body.parent_id ?? null,
      rotation: 0,
      locked: false,
    };
    const fit = (w: number, h: number, long = 800) => {
      const k = Math.min(1, long / Math.max(w, h, 1));
      return { w: Math.round(w * k), h: Math.round(h * k) };
    };
    const image = async (fileId: string, props: Record<string, unknown>) => {
      const size = await this.fileSize(fileId);
      return {
        ...at,
        type: 'image' as const,
        ...fit(size.w, size.h),
        props: { file_id: fileId, status: 'ready', ...props },
      };
    };
    switch (body.source) {
      case 'file': {
        const [f] = (await this.db.execute(sql`
          SELECT id, purpose::text AS purpose FROM files
           WHERE id = ${body.file_id} AND owner_user_id = ${me} AND deleted_at IS NULL`)) as unknown as {
          id: string;
          purpose: string;
        }[];
        if (!f) throw new ApiError('NOT_FOUND');
        return {
          elements: [
            await image(f.id, {
              made_with_ai: f.purpose === 'ai_output',
              source: { kind: 'upload', id: f.id },
            }),
          ],
          trusted: [],
        };
      }
      case 'project_asset': {
        if (!doc.project_id) throw new ApiError('NOT_FOUND');
        const [a] = (await this.db.execute(sql`
          SELECT a.made_with_ai, coalesce(a.file_id, d.file_id, la.file_id, rv.file_id, o.file_id) AS file_id
            FROM project_assets a
            LEFT JOIN studio_designs d ON d.id = a.studio_design_id
            LEFT JOIN library_assets la ON la.id = a.library_asset_id
            LEFT JOIN redesign_versions rv ON rv.id = a.redesign_version_id
            LEFT JOIN ai_run_outputs o ON o.id = a.ai_run_output_id
           WHERE a.id = ${body.asset_id} AND a.project_id = ${doc.project_id} AND a.deleted_at IS NULL`)) as unknown as {
          made_with_ai: boolean;
          file_id: string | null;
        }[];
        if (!a || !a.file_id) throw new ApiError('NOT_FOUND');
        return {
          elements: [
            await image(a.file_id, {
              made_with_ai: a.made_with_ai,
              source: { kind: 'project_asset', id: body.asset_id },
            }),
          ],
          trusted: [a.file_id],
        };
      }
      // Scenario 2 W2.03: a Tatva AI room picture from this canvas's board brief, in a new frame. The
      // generated marker comes from the run's own facts; a picture already on the canvas is refused.
      case 'ai_output': {
        if (!doc.project_id) throw new ApiError('NOT_FOUND');
        const g = await this.generatedMarker(this.db, doc.id, body.output_id);
        if (!g) throw new ApiError('NOT_FOUND');
        const [placed] = (await this.db.execute(sql`
          SELECT 1 FROM canvas_elements WHERE document_id = ${doc.id} AND deleted_at IS NULL
             AND props -> 'generated' ->> 'ai_run_output_id' = ${body.output_id}`)) as unknown as unknown[];
        if (placed) throw new ApiError('INVALID_STATE', { reason: 'already_placed' });
        const pic = await image(g.file_id, {
          made_with_ai: true,
          alt: 'Tatva AI concept: a visual idea of the room from your board brief',
          generated: g.marker,
        });
        const pad = 24;
        const head = 56;
        return {
          elements: [
            {
              ...at,
              type: 'frame' as const,
              w: pic.w + pad * 2,
              h: pic.h + head + pad,
              props: { name: 'Tatva AI concept', generated: g.marker },
            },
            { ...pic, x: pad, y: head, parent_id: IMPORT_FRAME },
          ],
          trusted: [g.file_id],
        };
      }
      default:
        break;
    }
    await this.assertInteriorOn();
    switch (body.source) {
      case 'collection_item': {
        const [r] = (await this.db.execute(sql`
          SELECT ci.made_with_ai, coalesce(d.file_id, la.file_id) AS file_id,
                 coalesce(l.attribution_text, ld.attribution_text, d.attribution->>'creator') AS credit,
                 coalesce(l.allowed_display, ld.allowed_display, d.source_kind::text <> 'licensed') AS display,
                 coalesce(la.status::text = 'published', d.status::text = 'published', false) AS published,
                 c.status = 'live' AS live
            FROM collection_items ci
            JOIN collections c ON c.id = ci.collection_id
            LEFT JOIN library_assets la ON la.id = ci.library_asset_id
            LEFT JOIN content_licences l ON l.id = la.licence_id
            LEFT JOIN studio_designs d ON d.id = ci.studio_design_id
            LEFT JOIN library_assets lad ON lad.studio_design_id = d.id
            LEFT JOIN content_licences ld ON ld.id = lad.licence_id
           WHERE ci.id = ${body.item_id}`)) as unknown as {
          made_with_ai: boolean;
          file_id: string | null;
          credit: string | null;
          display: boolean;
          published: boolean;
          live: boolean;
        }[];
        if (!r || !r.file_id || !r.live || !r.published || !r.display)
          throw new ApiError('NOT_FOUND');
        const props: Record<string, unknown> = {
          made_with_ai: r.made_with_ai,
          caption: true,
          source: { kind: 'collection_item', id: body.item_id },
        };
        if (r.credit) Object.assign(props, { credit: r.credit.slice(0, 300), credit_locked: true });
        return { elements: [await image(r.file_id, props)], trusted: [r.file_id] };
      }
      case 'redesign_version': {
        const [v] = (await this.db.execute(sql`
          SELECT rv.file_id, rv.made_with_ai, rv.project_id FROM redesign_versions rv
           WHERE rv.id = ${body.version_id} AND rv.deleted_at IS NULL
             AND (rv.user_id = ${me}
                  OR (${doc.project_id}::uuid IS NOT NULL AND EXISTS (
                        SELECT 1 FROM project_assets a WHERE a.project_id = ${doc.project_id} AND a.redesign_version_id = rv.id AND a.deleted_at IS NULL)))`)) as unknown as {
          file_id: string;
          made_with_ai: boolean;
          project_id: string;
        }[];
        if (!v) throw new ApiError('NOT_FOUND');
        return {
          elements: [
            await image(v.file_id, {
              made_with_ai: v.made_with_ai,
              source: { kind: 'redesign_version', id: body.version_id, project_id: v.project_id },
            }),
          ],
          trusted: [v.file_id],
        };
      }
      case 'board_item': {
        // MVP-T14: every board item kind. Ideas and library designs go through their eligible views
        // (a taken-down or expired source is refused, never placed) and carry their credit, locked;
        // a Tatva AI design is marked made with Tatva AI; notes and labels become notes. A kind with
        // nothing to place answers BOARD_ITEM_KIND_UNAVAILABLE with the kind, so the screen can say why.
        const [b] = (await this.db.execute(sql`
          SELECT i.kind::text AS kind, i.file_id, i.swatch, i.note_text, i.label_text, i.product_id,
                 nullif(i.snapshot->>'professional_name', '') AS pro_name,
                 i.snapshot->>'source' AS saved_from,
                 i.portfolio_image_id IS NOT NULL AS has_idea, ie.file_id AS idea_file,
                 i.ai_run_output_id IS NOT NULL AS has_ai, o.file_id AS ai_file,
                 i.studio_design_id IS NOT NULL AS has_design, lde.file_id AS design_file,
                 lde.attribution_text AS design_credit
            FROM board_items i JOIN boards b ON b.id = i.board_id
            LEFT JOIN ideas_eligible ie ON ie.idea_id = i.portfolio_image_id
            LEFT JOIN ai_run_outputs o ON o.id = i.ai_run_output_id
            LEFT JOIN library_designs_eligible lde ON lde.design_id = i.studio_design_id
           WHERE i.id = ${body.item_id} AND b.owner_user_id = ${me} AND b.deleted_at IS NULL`)) as unknown as {
          kind: string;
          file_id: string | null;
          swatch: unknown;
          note_text: string | null;
          label_text: string | null;
          product_id: string | null;
          pro_name: string | null;
          saved_from: string | null;
          has_idea: boolean;
          idea_file: string | null;
          has_ai: boolean;
          ai_file: string | null;
          has_design: boolean;
          design_file: string | null;
          design_credit: string | null;
        }[];
        if (!b) throw new ApiError('NOT_FOUND');
        const sw = json<{ hex?: string; name?: string } | null>(b.swatch);
        if (sw?.hex && /^#[0-9a-f]{6}$/i.test(sw.hex))
          return {
            elements: [
              {
                ...at,
                type: 'swatch',
                w: 160,
                h: 200,
                props: { hex: sw.hex.toLowerCase(), name: (sw.name ?? sw.hex).slice(0, 120) },
              },
            ],
            trusted: [],
          };
        if (b.product_id)
          return this.resolveImport(actor, doc, {
            source: 'catalogue_product',
            product_id: b.product_id,
            // AI-09: saved from "Shop the look", so its card says "Similar" like any match does.
            ...(b.saved_from === 'shop_the_look' ? { match: 'similar' as const } : {}),
            x: body.x,
            y: body.y,
            parent_id: body.parent_id,
          });
        const from = {
          board_item_id: body.item_id,
          source: { kind: 'board_item', id: body.item_id },
        };
        const credited = (credit: string | null) =>
          credit ? { credit: credit.slice(0, 300), credit_locked: true } : {};
        if (b.has_idea) {
          if (!b.idea_file)
            throw new ApiError('BOARD_ITEM_KIND_UNAVAILABLE', {
              kind: b.kind,
              reason: 'unavailable',
            });
          return {
            elements: [
              await image(b.idea_file, { ...from, caption: true, ...credited(b.pro_name) }),
            ],
            trusted: [b.idea_file],
          };
        }
        if (b.has_design) {
          if (!b.design_file)
            throw new ApiError('BOARD_ITEM_KIND_UNAVAILABLE', {
              kind: b.kind,
              reason: 'unavailable',
            });
          return {
            elements: [
              await image(b.design_file, { ...from, caption: true, ...credited(b.design_credit) }),
            ],
            trusted: [b.design_file],
          };
        }
        if (b.has_ai) {
          if (!b.ai_file)
            throw new ApiError('BOARD_ITEM_KIND_UNAVAILABLE', {
              kind: b.kind,
              reason: 'unavailable',
            });
          return {
            elements: [await image(b.ai_file, { ...from, made_with_ai: true })],
            trusted: [b.ai_file],
          };
        }
        if (b.file_id) return { elements: [await image(b.file_id, from)], trusted: [b.file_id] };
        const text = b.note_text ?? b.label_text;
        if (text)
          return {
            elements: [{ ...at, type: 'sticky', w: 200, h: 200, props: { text } }],
            trusted: [],
          };
        throw new ApiError('BOARD_ITEM_KIND_UNAVAILABLE', {
          kind: b.kind,
          reason: 'not_supported',
        });
      }
      case 'catalogue_product': {
        const [p] = (await this.db.execute(sql`
          SELECT p.name, (SELECT m.name FROM catalogue_makers m WHERE m.id = p.maker_id) AS maker,
                 (SELECT pi.file_id FROM catalogue_product_images pi
                    JOIN catalogue_source_permissions sp ON sp.id = pi.permission_id
                   WHERE pi.product_id = p.id AND sp.allow_display AND sp.revoked_at IS NULL
                     AND (sp.expires_on IS NULL OR sp.expires_on >= current_date)
                   ORDER BY pi.position LIMIT 1) AS file_id,
                 (SELECT jsonb_build_object('width_mm', v.width_mm, 'depth_mm', v.depth_mm, 'height_mm', v.height_mm, 'size_provenance', v.size_provenance)
                    FROM catalogue_variants v WHERE v.product_id = p.id ORDER BY v.code LIMIT 1) AS size
            FROM catalogue_products p WHERE p.id = ${body.product_id} AND p.status = 'active'`)) as unknown as {
          name: string;
          maker: string | null;
          file_id: string | null;
          size: unknown;
        }[];
        if (!p) throw new ApiError('NOT_FOUND');
        const size = json<{
          width_mm: number;
          depth_mm: number;
          height_mm: number;
          size_provenance: string;
        } | null>(p.size);
        const line = size ? scene.sizeLine(size) : null;
        const props: Record<string, unknown> = {
          product_id: body.product_id,
          file_id: p.file_id,
          name: p.name.slice(0, 120),
          ...(p.maker ? { maker: p.maker.slice(0, 120) } : {}),
          from: body.match ? 'design' : 'catalogue',
          caption: true,
        };
        if (line) props.size_line = line;
        if (body.match) props.match = body.match;
        return {
          elements: [{ ...at, type: 'product', w: 240, h: 320, props }],
          trusted: p.file_id ? [p.file_id] : [],
        };
      }
      case 'catalogue_finish': {
        const [f] = (await this.db.execute(sql`
          SELECT label, family, swatch_hex FROM catalogue_finishes WHERE id = ${body.finish_id} AND swatch_hex IS NOT NULL`)) as unknown as {
          label: string;
          family: string | null;
          swatch_hex: string;
        }[];
        if (!f) throw new ApiError('NOT_FOUND');
        const props: Record<string, unknown> = {
          name: f.label.slice(0, 120),
          hex: f.swatch_hex.toLowerCase(),
          finish_id: body.finish_id,
        };
        if (f.family) props.family = f.family.slice(0, 60);
        return { elements: [{ ...at, type: 'swatch', w: 160, h: 200, props }], trusted: [] };
      }
      case 'plan_snapshot': {
        const [pl] = (await this.db.execute(sql`
          SELECT p.title, p.current_version FROM home_plans p
           WHERE p.id = ${body.plan_id} AND p.deleted_at IS NULL
             AND ${planReachable('p', me)}`)) as unknown as {
          title: string;
          current_version: number;
        }[];
        if (!pl) throw new ApiError('NOT_FOUND');
        // The snapshot picture is drawn on the client and uploaded by the caller as a canvas asset.
        const [f] = (await this.db.execute(sql`
          SELECT id FROM files WHERE id = ${body.file_id} AND owner_user_id = ${me} AND deleted_at IS NULL AND purpose = 'canvas_asset'`)) as unknown as {
          id: string;
        }[];
        if (!f) throw new ApiError('NOT_FOUND');
        const size = await this.fileSize(f.id);
        return {
          elements: [
            {
              ...at,
              type: 'plan_snapshot',
              ...fit(size.w, size.h, 600),
              props: {
                plan_id: body.plan_id,
                version: pl.current_version,
                file_id: f.id,
                title: pl.title.slice(0, 120),
              },
            },
          ],
          trusted: [],
        };
      }
      case 'palette': {
        await this.checkFile(this.db as unknown as Tx, me, doc, body.file_id);
        const [ff] = (await this.db.execute(
          sql`SELECT dominant_colours FROM file_features WHERE file_id = ${body.file_id}`,
        )) as unknown as { dominant_colours: unknown }[];
        const colours =
          json<{ hex: string; weight?: number; role?: string | null }[]>(
            ff?.dominant_colours ?? '[]',
          ) ?? [];
        const chips = scene.buildPalette(
          colours.map((c) => ({ hex: c.hex, weight: c.weight, name: null })),
        );
        if (!chips)
          throw new ApiError('VALIDATION_FAILED', {
            issues: [{ path: '$.file_id', rule: 'too_few_colours' }],
          });
        return {
          elements: chips.map((c, i) => ({
            ...at,
            x: body.x + i * 128,
            type: 'swatch' as const,
            w: 112,
            h: 140,
            props: { hex: c.hex, name: c.name },
          })),
          trusted: [],
        };
      }
      default:
        throw new ApiError('NOT_FOUND');
    }
  }

  /**
   * MB-03 FR-5: every imported item says where it came from and what it was called there, for the
   * layers list. Whose it is stays in the credit, as before.
   */
  private async withSource<T extends { type: string; props: Record<string, unknown> }>(
    elements: T[],
    body: CanvasImport,
  ): Promise<T[]> {
    const from = await this.sourceOf(body);
    if (!from) return elements;
    return elements.map((e) => {
      if (!['image', 'product', 'swatch', 'sticky', 'plan_snapshot'].includes(e.type)) return e;
      const was = (e.props.source as Record<string, unknown> | undefined) ?? {
        kind: from.kind,
        id: from.id,
      };
      const title = from.title?.replace(/\s+/g, ' ').trim().slice(0, 120);
      return { ...e, props: { ...e.props, source: { ...was, ...(title ? { title } : {}) } } };
    });
  }

  private async sourceOf(
    body: CanvasImport,
  ): Promise<{ kind: string; id: string; title: string | null } | null> {
    const named = async (kind: string, itemId: string, query: ReturnType<typeof sql>) => {
      const [r] = (await this.db.execute(query)) as unknown as { title: string | null }[];
      return { kind, id: itemId, title: r?.title ?? null };
    };
    switch (body.source) {
      case 'file':
      case 'palette':
        // For a palette: the photo its colours were read from.
        return { kind: 'upload', id: body.file_id, title: null };
      case 'project_asset':
        return named(
          'project_asset',
          body.asset_id,
          sql`SELECT title FROM project_assets WHERE id = ${body.asset_id}`,
        );
      case 'collection_item':
        return named(
          'collection_item',
          body.item_id,
          sql`SELECT c.title FROM collection_items ci JOIN collections c ON c.id = ci.collection_id WHERE ci.id = ${body.item_id}`,
        );
      case 'redesign_version':
        return named(
          'redesign_version',
          body.version_id,
          sql`SELECT 'Version ' || ${sql.raw(versionSeenNumberSql('rv'))} AS title
                FROM redesign_versions rv WHERE rv.id = ${body.version_id}`,
        );
      case 'board_item':
        return named(
          'board_item',
          body.item_id,
          sql`SELECT coalesce(nullif(snapshot->>'title', ''), label_text) AS title FROM board_items WHERE id = ${body.item_id}`,
        );
      case 'catalogue_product':
        return named(
          'catalogue_product',
          body.product_id,
          sql`SELECT name AS title FROM catalogue_products WHERE id = ${body.product_id}`,
        );
      case 'catalogue_finish':
        return named(
          'catalogue_finish',
          body.finish_id,
          sql`SELECT label AS title FROM catalogue_finishes WHERE id = ${body.finish_id}`,
        );
      case 'plan_snapshot':
        return named(
          'plan',
          body.plan_id,
          sql`SELECT title FROM home_plans WHERE id = ${body.plan_id}`,
        );
      case 'ai_output':
        return { kind: 'ai_output', id: body.output_id, title: null };
      default:
        return null;
    }
  }

  /** Places an import as one undoable batch on top of its parent's children. */
  async importInto(
    actor: UserActor,
    id: string,
    body: CanvasImport,
    key?: string,
  ): Promise<CanvasOpResult> {
    await this.assertOn();
    const { doc } = await this.access(this.db, actor.userId, id, 'edit');
    // G-14 gap: with an Idempotency-Key the new elements get ids derived from it, so a retried import
    // finds its own elements and answers them again instead of placing the item twice.
    const k = key?.trim();
    if (k !== undefined && !/^[0-9a-f-]{36}$/i.test(k))
      throw new ApiError('IDEMPOTENCY_KEY_REQUIRED');
    const idFor = (i: number) =>
      k ? derivedUuid(`${actor.userId}|${id}|${k}|${i}`) : randomUUID();
    if (k) {
      const again = (await this.db.execute(sql`
        SELECT ${ELEMENT_COLUMNS} FROM canvas_elements
         WHERE document_id = ${id} AND id = ${idFor(0)}::uuid`)) as unknown as ElRow[];
      if (again.length) {
        const all = (await this.db.execute(sql`
          SELECT ${ELEMENT_COLUMNS} FROM canvas_elements
           WHERE document_id = ${id} AND id IN (SELECT jsonb_array_elements_text(${JSON.stringify(
             Array.from({ length: 64 }, (_, i) => idFor(i)),
           )}::jsonb)::uuid)`)) as unknown as ElRow[];
        return { version: doc.version, merged: false, elements: all.map((r) => this.element(r)) };
      }
    }
    const { elements: found, trusted } = await this.resolveImport(actor, doc, body);
    const elements = (await this.features.isOn('mvx_moodboard_imports'))
      ? await this.withSource(found, body)
      : found;
    const [top] = (await this.db.execute(sql`
      SELECT coalesce(max(z), 0)::float AS z FROM canvas_elements WHERE document_id = ${id} AND deleted_at IS NULL
         AND parent_id IS NOT DISTINCT FROM ${body.parent_id ?? null}`)) as unknown as {
      z: number;
    }[];
    const z0 = Number(top?.z ?? 0);
    const result = await this.applyBatch(
      actor,
      id,
      {
        base_version: doc.version,
        ops: elements.map((e, i) => ({
          op: 'create' as const,
          element: {
            ...e,
            ...(e.parent_id === IMPORT_FRAME ? { parent_id: idFor(0) } : {}),
            id: idFor(i),
            z: z0 + 1 + i,
          },
        })),
      },
      new Set(trusted),
    );
    if (doc.project_id) await this.recordProvenance(actor.userId, doc.project_id, id, body);
    return result;
  }

  /**
   * G-14 gap: an item brought into a project's canvas from outside the project (a Collections design,
   * a catalogue product, a Studio version) is listed in the project's assets too, with where it came
   * from. Only for a member who may edit the project; a canvas editor who is not one places the item
   * on the canvas only. A second import of the same item adds nothing (the assets' unique indexes).
   */
  async recordProvenance(
    me: string,
    projectId: string,
    canvasId: string,
    body: CanvasImport,
  ): Promise<void> {
    const provenance = JSON.stringify({
      origin: 'canvas_import',
      canvas_document_id: canvasId,
      linked_by: 'member',
    });
    await this.db.transaction(async (tx) => {
      try {
        const head = await projectAccess(tx, me, projectId, 'edit');
        if (head.archived) return;
      } catch {
        return;
      }
      if (body.source === 'catalogue_product') {
        await tx.execute(sql`
          INSERT INTO project_assets (project_id, kind, catalogue_product_id, source_kind, provenance, added_by)
          VALUES (${projectId}, 'product', ${body.product_id}, 'catalogue', ${provenance}::jsonb, ${me})
          ON CONFLICT DO NOTHING`);
      } else if (body.source === 'redesign_version') {
        await tx.execute(sql`
          INSERT INTO project_assets (project_id, kind, redesign_version_id, source_kind, provenance, added_by)
          VALUES (${projectId}, 'redesign_version', ${body.version_id}, 'studio', ${provenance}::jsonb, ${me})
          ON CONFLICT DO NOTHING`);
      } else if (body.source === 'collection_item') {
        await tx.execute(sql`
          INSERT INTO project_assets (project_id, kind, studio_design_id, library_asset_id, source_kind, provenance, added_by)
          SELECT ${projectId}, CASE WHEN ci.studio_design_id IS NOT NULL THEN 'studio_design' ELSE 'library_asset' END,
                 ci.studio_design_id, CASE WHEN ci.studio_design_id IS NULL THEN ci.library_asset_id END,
                 'collection', ${provenance}::jsonb, ${me}
            FROM collection_items ci
           WHERE ci.id = ${body.item_id} AND (ci.studio_design_id IS NOT NULL OR ci.library_asset_id IS NOT NULL)
          ON CONFLICT DO NOTHING`);
      }
    });
  }

  /**
   * MB-08 FR-1: the saves of this room on the project's own boards first, then the room's saves on
   * other boards, then the project's other saves, then the rest; newest first in each. A save's room
   * is its section's, else its board's, else the idea's own. Words alone (a note, a label) are last:
   * they are not a save and are never sent.
   */
  private roomFirst(room: RoomType, projectId: string | null) {
    const here = sql`(coalesce(
      (SELECT s.room_type FROM board_sections s WHERE s.id = i.section_id),
      b.room_type, ie.room_type, lde.room_type) IS NOT DISTINCT FROM ${room}::room_type)`;
    const ours = projectId
      ? sql`EXISTS (SELECT 1 FROM project_assets a
           WHERE a.project_id = ${projectId} AND a.board_id = b.id AND a.kind = 'board' AND a.deleted_at IS NULL)`
      : sql`false`;
    return sql`i.kind IN ('note', 'label'),
      CASE WHEN ${here} AND ${ours} THEN 0 WHEN ${here} THEN 1 WHEN ${ours} THEN 2 ELSE 3 END,
      i.created_at DESC, i.id`;
  }

  /** G-14: one page of the import panel's tab, only what the caller may place. */
  async importCandidates(
    actor: UserActor,
    id: string,
    tab: CanvasImportTab,
    words = '',
    room?: RoomType,
  ): Promise<CanvasImportList> {
    await this.assertOn();
    const { doc } = await this.access(this.db, actor.userId, id, 'view');
    const me = actor.userId;
    // MB-03: what was typed, matched anywhere in a name; `%` and `_` stand for themselves.
    const q = words ? `%${words.replace(/[\\%_]/g, '\\$&')}%` : null;
    if (tab !== 'uploads' && tab !== 'project_assets') await this.assertInteriorOn();
    type Row = {
      id: string;
      title: string | null;
      file_id: string | null;
      hex: string | null;
      credit: string | null;
      made_with_ai: boolean | null;
    };
    let rows: Row[] = [];
    let source: CanvasImportCandidate['source'] = 'upload';
    if (tab === 'uploads') {
      source = 'upload';
      rows = (await this.db.execute(sql`
        SELECT id, NULL AS title, id AS file_id, NULL AS hex, NULL AS credit, purpose = 'ai_output' AS made_with_ai FROM files
         WHERE owner_user_id = ${me} AND deleted_at IS NULL AND purpose IN ('canvas_asset', 'board_photo', 'ai_output') AND upload_completed_at IS NOT NULL
         ORDER BY created_at DESC LIMIT 60`)) as unknown as Row[];
    } else if (tab === 'project_assets') {
      source = 'project_asset';
      if (doc.project_id)
        rows = (await this.db.execute(sql`
          SELECT a.id, a.title, coalesce(a.file_id, d.file_id, la.file_id, rv.file_id, o.file_id) AS file_id, NULL AS hex, NULL AS credit, a.made_with_ai
            FROM project_assets a
            LEFT JOIN studio_designs d ON d.id = a.studio_design_id
            LEFT JOIN library_assets la ON la.id = a.library_asset_id
            LEFT JOIN redesign_versions rv ON rv.id = a.redesign_version_id
            LEFT JOIN ai_run_outputs o ON o.id = a.ai_run_output_id
           WHERE a.project_id = ${doc.project_id} AND a.deleted_at IS NULL
             AND coalesce(a.file_id, d.file_id, la.file_id, rv.file_id, o.file_id) IS NOT NULL
           ORDER BY a.created_at DESC LIMIT 60`)) as unknown as Row[];
    } else if (tab === 'collections') {
      source = 'collection_item';
      rows = (await this.db.execute(sql`
        SELECT ci.id, c.title, coalesce(d.file_id, la.file_id) AS file_id, NULL AS hex,
               coalesce(l.attribution_text, ld.attribution_text, d.attribution->>'creator') AS credit, ci.made_with_ai
          FROM collection_items ci
          JOIN collections c ON c.id = ci.collection_id AND c.status = 'live'
          LEFT JOIN library_assets la ON la.id = ci.library_asset_id
          LEFT JOIN content_licences l ON l.id = la.licence_id
          LEFT JOIN studio_designs d ON d.id = ci.studio_design_id
          LEFT JOIN library_assets lad ON lad.studio_design_id = d.id
          LEFT JOIN content_licences ld ON ld.id = lad.licence_id
         WHERE coalesce(la.status::text = 'published', d.status::text = 'published', false)
           AND coalesce(l.allowed_display, ld.allowed_display, d.source_kind::text <> 'licensed')
           AND coalesce(d.file_id, la.file_id) IS NOT NULL
         ORDER BY c.published_at DESC NULLS LAST, ci.position LIMIT 60`)) as unknown as Row[];
    } else if (tab === 'studio') {
      source = 'redesign_version';
      rows = (await this.db.execute(sql`
        SELECT rv.id, ('Version ' || ${sql.raw(versionSeenNumberSql('rv'))}) AS title, rv.file_id, NULL AS hex, NULL AS credit, rv.made_with_ai
          FROM redesign_versions rv WHERE rv.user_id = ${me} AND rv.deleted_at IS NULL ORDER BY rv.created_at DESC LIMIT 60`)) as unknown as Row[];
    } else if (tab === 'boards') {
      source = 'board_item';
      rows = (await this.db.execute(sql`
        SELECT i.id, coalesce(i.label_text, i.note_text, i.snapshot->>'title', b.name) AS title,
               coalesce(i.file_id, ie.file_id, lde.file_id, o.file_id) AS file_id, i.swatch->>'hex' AS hex,
               coalesce(lde.attribution_text, CASE WHEN ie.file_id IS NOT NULL THEN nullif(i.snapshot->>'professional_name', '') END) AS credit,
               (b.made_with_ai OR i.ai_run_output_id IS NOT NULL) AS made_with_ai
          FROM board_items i JOIN boards b ON b.id = i.board_id
          LEFT JOIN ideas_eligible ie ON ie.idea_id = i.portfolio_image_id
          LEFT JOIN ai_run_outputs o ON o.id = i.ai_run_output_id
          LEFT JOIN library_designs_eligible lde ON lde.design_id = i.studio_design_id
         WHERE b.owner_user_id = ${me} AND b.deleted_at IS NULL
           ${q ? sql`AND concat_ws(' ', i.label_text, i.note_text, i.snapshot->>'title', i.snapshot->>'professional_name', i.swatch->>'name', b.name) ILIKE ${q}` : sql``}
         ORDER BY ${room ? this.roomFirst(room, doc.project_id) : sql`b.last_edited_at DESC, i.sort_order`} LIMIT 60`)) as unknown as Row[];
    } else if (tab === 'catalogue') {
      const products = (await this.db.execute(sql`
        SELECT p.id, p.name AS title,
               (SELECT pi.file_id FROM catalogue_product_images pi JOIN catalogue_source_permissions sp ON sp.id = pi.permission_id
                 WHERE pi.product_id = p.id AND sp.allow_display AND sp.revoked_at IS NULL AND (sp.expires_on IS NULL OR sp.expires_on >= current_date)
                 ORDER BY pi.position LIMIT 1) AS file_id,
               NULL AS hex, NULL AS credit, false AS made_with_ai
          FROM catalogue_products p WHERE p.status = 'active' ${q ? sql`AND p.name ILIKE ${q}` : sql``} ORDER BY p.name LIMIT 40`)) as unknown as Row[];
      const finishes = (await this.db.execute(sql`
        SELECT id, label AS title, NULL AS file_id, swatch_hex AS hex, family AS credit, false AS made_with_ai
          FROM catalogue_finishes WHERE swatch_hex IS NOT NULL ${q ? sql`AND concat_ws(' ', label, family) ILIKE ${q}` : sql``} ORDER BY family NULLS LAST, label LIMIT 40`)) as unknown as Row[];
      const map = (r: Row, s: CanvasImportCandidate['source']): CanvasImportCandidate => ({
        source: s,
        id: r.id,
        title: r.title ?? '',
        file_id: r.file_id,
        hex: r.hex,
        credit: r.credit,
        made_with_ai: !!r.made_with_ai,
      });
      return {
        tab,
        data: [
          ...products.map((r) => map(r, 'catalogue_product')),
          ...finishes.map((r) => map(r, 'catalogue_finish')),
        ],
      };
    } else if (tab === 'plans') {
      source = 'plan';
      rows = (await this.db.execute(sql`
        SELECT p.id, p.title, NULL AS file_id, NULL AS hex, NULL AS credit, false AS made_with_ai FROM home_plans p
         WHERE p.deleted_at IS NULL AND ${planReachable('p', me)}
         ORDER BY p.updated_at DESC LIMIT 60`)) as unknown as Row[];
    }
    return {
      tab,
      data: rows.map((r) => ({
        source,
        id: r.id,
        title: r.title ?? '',
        file_id: r.file_id,
        hex: r.hex,
        credit: r.credit,
        made_with_ai: !!r.made_with_ai,
      })),
    };
  }

  /**
   * G-14: a picture on a canvas, served to anyone who may view the document. The file must be on a
   * live element of that document, and the source's rights are checked again on every read: a
   * collection item whose collection is no longer live or whose licence no longer allows display, and
   * a catalogue picture whose permission was revoked or expired, stop showing at once (the element
   * keeps its place and shows the empty tile).
   */
  async fileUrl(
    actor: UserActor,
    id: string,
    fileId: string,
    variant: 'display' | 'thumb',
  ): Promise<string> {
    await this.assertOn();
    const { guest } = await this.access(this.db, actor.userId, id, 'view', false, true);
    if (guest) {
      const rows = (await this.db.execute(sql`
        SELECT ${ELEMENT_COLUMNS} FROM canvas_elements WHERE document_id = ${id} AND deleted_at IS NULL`)) as unknown as ElRow[];
      if (!shownToGuest(rows).some((r) => r.file_id === fileId)) throw new ApiError('NOT_FOUND');
    }
    return this.signedFile(id, fileId, variant);
  }

  /**
   * MB-03: the small picture of something that could be added, so a saved idea is chosen by sight. The
   * import's own rights table decides, so nothing shows here that could not be placed.
   */
  async candidateThumb(
    actor: UserActor,
    id: string,
    source: CanvasCandidateSource,
    itemId: string,
  ): Promise<string> {
    await this.assertOn();
    if (!(await this.features.isOn('mvx_moodboard_imports'))) throw new ApiError('FEATURE_OFF');
    const { doc } = await this.access(this.db, actor.userId, id, 'edit');
    const at = { x: 0, y: 0 };
    const body: Record<CanvasCandidateSource, CanvasImport> = {
      upload: { source: 'file', file_id: itemId, ...at },
      project_asset: { source: 'project_asset', asset_id: itemId, ...at },
      collection_item: { source: 'collection_item', item_id: itemId, ...at },
      redesign_version: { source: 'redesign_version', version_id: itemId, ...at },
      board_item: { source: 'board_item', item_id: itemId, ...at },
      catalogue_product: { source: 'catalogue_product', product_id: itemId, ...at },
    };
    const { elements } = await this.resolveImport(actor, doc, body[source]);
    const fileId = elements[0]?.props.file_id;
    if (typeof fileId !== 'string') throw new ApiError('NOT_FOUND');
    return this.readableUrl(fileId, 'thumb');
  }

  /** The signed link for a picture on a live element of the document, rights re-checked (G-14, G-15 links). */
  async signedFile(id: string, fileId: string, variant: 'display' | 'thumb'): Promise<string> {
    const [e] = (await this.db.execute(sql`
      SELECT e.props FROM canvas_elements e
       WHERE e.document_id = ${id} AND e.file_id = ${fileId} AND e.deleted_at IS NULL LIMIT 1`)) as unknown as {
      props: unknown;
    }[];
    if (!e) throw new ApiError('NOT_FOUND');
    const props = json<Record<string, unknown>>(e.props) ?? {};
    const src = props.source as { kind?: string; id?: string } | undefined;
    if (src?.kind === 'collection_item' && src.id) {
      const [ok] = (await this.db.execute(sql`
        SELECT 1 FROM collection_items ci JOIN collections c ON c.id = ci.collection_id AND c.status = 'live'
          LEFT JOIN library_assets la ON la.id = ci.library_asset_id
          LEFT JOIN content_licences l ON l.id = la.licence_id
          LEFT JOIN studio_designs d ON d.id = ci.studio_design_id
          LEFT JOIN library_assets lad ON lad.studio_design_id = d.id
          LEFT JOIN content_licences ld ON ld.id = lad.licence_id
         WHERE ci.id = ${src.id}
           AND coalesce(la.status::text = 'published', d.status::text = 'published', false)
           AND coalesce(l.allowed_display, ld.allowed_display, d.source_kind::text <> 'licensed')`)) as unknown as unknown[];
      if (!ok) throw new ApiError('NOT_FOUND');
    }
    if (typeof props.product_id === 'string') {
      const [ok] = (await this.db.execute(sql`
        SELECT 1 FROM catalogue_product_images pi JOIN catalogue_source_permissions sp ON sp.id = pi.permission_id
         WHERE pi.product_id = ${props.product_id} AND pi.file_id = ${fileId}
           AND sp.allow_display AND sp.revoked_at IS NULL AND (sp.expires_on IS NULL OR sp.expires_on >= current_date)`)) as unknown as unknown[];
      if (!ok) throw new ApiError('NOT_FOUND');
    }
    return this.readableUrl(fileId, variant);
  }

  /** The short private address of a clean picture. The caller has checked who may see it. */
  async readableUrl(fileId: string, variant: 'display' | 'thumb'): Promise<string> {
    const [f] = (await this.db.execute(sql`
      SELECT purpose::text AS purpose, scan_status::text AS scan, exif_stripped, variants FROM files WHERE id = ${fileId} AND deleted_at IS NULL`)) as unknown as {
      purpose: string;
      scan: string;
      exif_stripped: boolean;
      variants: unknown;
    }[];
    if (
      !f ||
      (NEVER_SERVED_PURPOSES as readonly string[]).includes(f.purpose) ||
      f.purpose === 'data_export'
    )
      throw new ApiError('NOT_FOUND');
    if (f.scan !== 'clean' || !f.exif_stripped) throw new ApiError('NOT_FOUND');
    const key = (json<Record<string, string>>(f.variants) ?? {})[variant];
    if (!key) throw new ApiError('NOT_FOUND');
    // A cut out picture (MB-03) keeps its see-through background, so it is a PNG.
    return (await this.storage.signedRead(key, pictureMime(key))).url;
  }
}

/** MB-07: what a professional asked to one moodboard sees: no hidden layer, nor what is inside one. */
export function shownToGuest(rows: readonly ElRow[]): ElRow[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const hidden = (r: ElRow | undefined, guard = 0): boolean =>
    !!r && (r.hidden || (guard < 50 && hidden(byId.get(r.parent_id ?? ''), guard + 1)));
  return rows.filter((r) => !hidden(r));
}
/** The ids of the owner's other records, and the private brief, stay with the owner (as on a link). */
function forGuest(e: CanvasElement): CanvasElement {
  const { source: _source, board_item_id: _item, brief: _brief, ...props } = e.props;
  return { ...e, props };
}

/** Every prepared copy is a JPEG, but for a cut out picture (MB-03), which is a PNG. */
export const pictureMime = (key: string) => (key.endsWith('.png') ? 'image/png' : 'image/jpeg');

/**
 * SMC-02: while `smc_templates` is off a write cannot give a frame a page size or a slot. One the
 * frame already has is kept, so turning the switch off loses nothing.
 */
function withoutPages(o: CanvasOp, byId: ReadonlyMap<string, ElRow>): CanvasOp {
  const strip = (props: Record<string, unknown>, stored: Record<string, unknown>) => {
    const { artboard: _page, slot: _slot, ...rest } = props;
    return {
      ...rest,
      ...(stored.artboard ? { artboard: stored.artboard } : {}),
      ...(stored.slot ? { slot: stored.slot } : {}),
    };
  };
  if (o.op === 'create' && o.element.type === 'frame')
    return { ...o, element: { ...o.element, props: strip(o.element.props, {}) } };
  if (o.op === 'update' && o.fields.props && byId.get(o.id)?.type === 'frame')
    return {
      ...o,
      fields: {
        ...o.fields,
        props: strip(
          o.fields.props,
          json<Record<string, unknown> | null>(byId.get(o.id)!.props) ?? {},
        ),
      },
    };
  return o;
}

/** A stable uuid (version 4 layout) from a string: the same import key always gives the same ids. */
function derivedUuid(seed: string): string {
  const h = createHash('sha256').update(seed).digest('hex');
  const v = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${v}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
