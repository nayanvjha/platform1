import { Inject, Injectable } from '@nestjs/common';
import type {
  AdminCanvasTemplate,
  AdminCanvasTemplateFull,
  AdminCanvasTemplateImport,
  AdminCanvasTemplateList,
  AdminCanvasTemplatePatch,
} from '@tatva/contracts';
import { LIBRARY_HOLDER_USER_ID, type DbHandle } from '@tatva/db';
import { sql, type SQL } from 'drizzle-orm';
import type { StaffActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import type { Runner } from '../conversations/conversation-views';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { CanvasDocumentsService } from './canvas-documents.service';
import {
  MEMBER_DOCUMENT,
  TEMPLATE_COLUMNS,
  TEMPLATE_PROBLEMS,
  type TemplateRow,
} from './canvas-template-sql';
import { templateCard } from './canvas-templates.service';

const json = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));
const iso = (v: string | Date) => new Date(v).toISOString();
const textArray = (v: readonly string[]) =>
  sql`ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify([...new Set(v)])}::jsonb))`;

type AdminRow = TemplateRow & {
  status: 'draft' | 'published';
  problems: unknown;
  published_at: string | Date | null;
  updated_at: string | Date;
};

/**
 * SMC-02: staff prepare templates. A template is composed in the ordinary canvas editor by the one
 * author account named in `canvas.template_author`, then copied here; staff never open a member's
 * canvas. The routes stay open while `smc_templates` is off so a first set can be ready.
 */
@Injectable()
export class CanvasTemplatesAdminService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly docs: CanvasDocumentsService,
  ) {}

  private get db() {
    return this.handle.db;
  }

  private async rows(runner: Runner, where: SQL): Promise<AdminCanvasTemplate[]> {
    const rows = (await runner.execute(sql`
      SELECT ${TEMPLATE_COLUMNS}, t.status, array_to_json(${TEMPLATE_PROBLEMS}) AS problems, t.published_at, t.updated_at
        FROM canvas_templates t JOIN canvas_documents d ON d.id = t.document_id
       WHERE d.deleted_at IS NULL AND ${where}
       ORDER BY t.updated_at DESC, d.id
       LIMIT 500`)) as unknown as AdminRow[];
    return rows.map((r) => ({
      ...templateCard(r),
      status: r.status,
      problems: json<AdminCanvasTemplate['problems']>(r.problems),
      published_at: r.published_at ? iso(r.published_at) : null,
      updated_at: iso(r.updated_at),
    }));
  }

  private async one(runner: Runner, id: string): Promise<AdminCanvasTemplate> {
    const [row] = await this.rows(runner, sql`d.id = ${id}`);
    if (!row) throw new ApiError('NOT_FOUND');
    return row;
  }

  async list(): Promise<AdminCanvasTemplateList> {
    return { data: await this.rows(this.db, sql`true`) };
  }

  async get(id: string): Promise<AdminCanvasTemplateFull> {
    return {
      template: await this.one(this.db, id),
      elements: await this.docs.elementsOf(this.db, id),
    };
  }

  async fileUrl(id: string, fileId: string, variant: 'display' | 'thumb'): Promise<string> {
    await this.one(this.db, id);
    return this.docs.signedFile(id, fileId, variant);
  }

  /** Only styles staff have published may be named, so a typing slip cannot hide a template. */
  private async checkStyles(runner: Runner, slugs: readonly string[] | undefined): Promise<void> {
    if (!slugs?.length) return;
    const [n] = (await runner.execute(sql`
      SELECT count(*)::int AS n FROM styles
       WHERE status = 'active' AND slug::text = ANY (${textArray(slugs)})`)) as unknown as {
      n: number;
    }[];
    if (n?.n !== new Set(slugs).size)
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.style_slugs', rule: 'unknown_style' }],
      });
  }

  async import(
    staff: StaffActor,
    body: AdminCanvasTemplateImport,
    reason: string,
  ): Promise<AdminCanvasTemplate> {
    const { user_id: author } = await this.settings.get(
      SETTING.canvasTemplateAuthor.key,
      SETTING.canvasTemplateAuthor.schema,
    );
    if (!author)
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.document_id', rule: 'template_author_not_set' }],
      });
    return this.db.transaction(async (tx) => {
      await this.checkStyles(tx, body.style_slugs);
      const [from] = (await tx.execute(sql`
        SELECT d.id FROM canvas_documents d
         WHERE d.id = ${body.document_id} AND d.owner_user_id = ${author} AND d.deleted_at IS NULL
           AND ${MEMBER_DOCUMENT}
           FOR SHARE OF d`)) as unknown as { id: string }[];
      if (!from) throw new ApiError('NOT_FOUND');
      const [d] = (await tx.execute(sql`
        INSERT INTO canvas_documents (owner_user_id, title, kind)
        VALUES (${LIBRARY_HOLDER_USER_ID}, ${body.title}, 'template') RETURNING id`)) as unknown as {
        id: string;
      }[];
      await tx.execute(sql`
        INSERT INTO canvas_templates (document_id, category, style_slugs, room_types, created_by_staff)
        VALUES (${d!.id}, ${body.category}, ${textArray(body.style_slugs)},
                ${textArray(body.room_types)}::room_type[], ${staff.staffId})`);
      await this.docs.copyElements(tx, from.id, d!.id, LIBRARY_HOLDER_USER_ID);
      const made = await this.one(tx, d!.id);
      await this.write(tx, staff, 'canvas.template.import', reason, null, made);
      return made;
    });
  }

  async patch(
    staff: StaffActor,
    id: string,
    body: AdminCanvasTemplatePatch,
    reason: string,
  ): Promise<AdminCanvasTemplate> {
    return this.change(staff, id, 'canvas.template.update', reason, async (tx) => {
      await this.checkStyles(tx, body.style_slugs);
      if (body.title !== undefined)
        await tx.execute(sql`UPDATE canvas_documents SET title = ${body.title} WHERE id = ${id}`);
      await tx.execute(sql`
        UPDATE canvas_templates SET
          category = ${body.category ?? sql`category`},
          style_slugs = ${body.style_slugs ? textArray(body.style_slugs) : sql`style_slugs`},
          room_types = ${body.room_types ? sql`${textArray(body.room_types)}::room_type[]` : sql`room_types`}
         WHERE document_id = ${id}`);
    });
  }

  async publish(staff: StaffActor, id: string, reason: string): Promise<AdminCanvasTemplate> {
    return this.change(staff, id, 'canvas.template.publish', reason, async (tx, before) => {
      if (before.problems.length)
        throw new ApiError('VALIDATION_FAILED', {
          issues: before.problems.map((rule) => ({ path: '$', rule })),
        });
      await tx.execute(sql`
        UPDATE canvas_templates SET status = 'published', published_at = coalesce(published_at, now()),
               published_by_staff = ${staff.staffId}
         WHERE document_id = ${id}`);
    });
  }

  async unpublish(staff: StaffActor, id: string, reason: string): Promise<AdminCanvasTemplate> {
    return this.change(staff, id, 'canvas.template.unpublish', reason, async (tx) => {
      await tx.execute(sql`
        UPDATE canvas_templates SET status = 'draft', published_at = NULL, published_by_staff = NULL
         WHERE document_id = ${id}`);
    });
  }

  private change(
    staff: StaffActor,
    id: string,
    action: string,
    reason: string,
    write: (tx: Tx, before: AdminCanvasTemplate) => Promise<void>,
  ): Promise<AdminCanvasTemplate> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT 1 FROM canvas_templates WHERE document_id = ${id} FOR UPDATE`);
      const before = await this.one(tx, id);
      await write(tx, before);
      const after = await this.one(tx, id);
      await this.write(tx, staff, action, reason, before, after);
      return after;
    });
  }

  private async write(
    tx: Tx,
    staff: StaffActor,
    action: string,
    reason: string,
    before: AdminCanvasTemplate | null,
    after: AdminCanvasTemplate,
  ): Promise<void> {
    const snap = (t: AdminCanvasTemplate) => ({
      title: t.title,
      category: t.category,
      styles: t.styles.map((s) => s.slug),
      room_types: t.room_types,
      status: t.status,
    });
    await this.audit.write(tx, {
      actor: { actorType: 'staff', actorId: staff.staffId, reason },
      action,
      entityType: 'canvas_template',
      entityId: after.id,
      ...(before ? { before: snap(before) } : {}),
      after: snap(after),
    });
  }
}
