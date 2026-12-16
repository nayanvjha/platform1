import { Inject, Injectable } from '@nestjs/common';
import { scene } from '@tatva/core';
import {
  CanvasSlot,
  type CanvasDocument,
  type CanvasElement,
  type CanvasSlotFill,
  type CanvasSlotFillResult,
  type CanvasOp,
  type CanvasTemplate,
  type CanvasTemplateApply,
  type CanvasTemplateFull,
  type CanvasTemplateList,
  type CanvasTemplateQuery,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql, type SQL } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { BoardSectionsService } from '../boards/sections.service';
import type { Runner } from '../conversations/conversation-views';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { CanvasDocumentsService } from './canvas-documents.service';
import { TEMPLATE_COLUMNS, VISIBLE_TEMPLATE, type TemplateRow } from './canvas-template-sql';

const json = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));
/** Filling one place: the place itself, the stand-in taken out, the item put in. */
const OPS_PER_SLOT = 3;

export const templateCard = (r: TemplateRow): Omit<CanvasTemplate, 'matches'> => ({
  id: r.id,
  title: r.title,
  category: r.category as CanvasTemplate['category'],
  styles: json<CanvasTemplate['styles']>(r.styles),
  room_types: json<CanvasTemplate['room_types']>(r.room_types),
  page: json<CanvasTemplate['page']>(r.page),
  slot_count: Number(r.slot_count),
});

/**
 * SMC-02: what a member does with board templates. Order and fill are decided by code from the board's
 * own items (`rankTemplates`, `fillSlots`), never by a model. A copy is independent: the template can
 * change or go and the copy stays as it was.
 */
@Injectable()
export class CanvasTemplatesService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly features: FeatureFlagsService,
    private readonly settings: SettingsService,
    private readonly docs: CanvasDocumentsService,
    private readonly boards: BoardSectionsService,
  ) {}

  private get db() {
    return this.handle.db;
  }

  private async assertOn(): Promise<void> {
    if (!(await this.features.isOn('smc_templates'))) throw new ApiError('FEATURE_OFF');
  }

  private async visible(runner: Runner, where: SQL): Promise<TemplateRow[]> {
    return (await runner.execute(sql`
      SELECT ${TEMPLATE_COLUMNS}
        FROM canvas_templates t JOIN canvas_documents d ON d.id = t.document_id
       WHERE ${VISIBLE_TEMPLATE} AND ${where}
       ORDER BY t.published_at DESC, d.id
       LIMIT 200`)) as unknown as TemplateRow[];
  }

  private async one(runner: Runner, id: string): Promise<TemplateRow> {
    const [row] = await this.visible(runner, sql`d.id = ${id}`);
    if (!row) throw new ApiError('NOT_FOUND');
    return row;
  }

  async list(actor: UserActor, q: CanvasTemplateQuery): Promise<CanvasTemplateList> {
    await this.assertOn();
    const cards = (
      await this.visible(
        this.db,
        sql`${q.category ? sql`t.category = ${q.category}` : sql`true`}
            AND ${q.style ? sql`${q.style} = ANY (t.style_slugs)` : sql`true`}
            AND ${q.room ? sql`${q.room}::room_type = ANY (t.room_types)` : sql`true`}`,
      )
    ).map(templateCard);
    if (!q.board_id) return { data: cards };
    const board = await this.boards.stylesAndRooms(actor.userId, q.board_id);
    const byId = new Map(cards.map((c) => [c.id, c]));
    return {
      data: scene
        .rankTemplates(
          board,
          cards.map((c) => ({
            id: c.id,
            styles: c.styles.map((s) => s.slug),
            rooms: c.room_types,
          })),
        )
        .map((r) => ({
          ...byId.get(r.id)!,
          matches: {
            styles: r.matched_styles,
            rooms: r.matched_rooms as CanvasTemplate['room_types'],
          },
        })),
    };
  }

  async get(id: string): Promise<CanvasTemplateFull> {
    await this.assertOn();
    const row = await this.one(this.db, id);
    return { template: templateCard(row), elements: await this.docs.elementsOf(this.db, id) };
  }

  /** A picture in a template, while the template itself may be seen. */
  async fileUrl(id: string, fileId: string, variant: 'display' | 'thumb'): Promise<string> {
    await this.assertOn();
    await this.one(this.db, id);
    return this.docs.signedFile(id, fileId, variant);
  }

  async apply(
    actor: UserActor,
    id: string,
    body: CanvasTemplateApply,
    key: string | undefined,
  ): Promise<{ status: number; body: CanvasDocument; replayed: boolean }> {
    await this.assertOn();
    const template = await this.one(this.db, id);
    return this.docs.create(
      actor,
      { title: body.title ?? template.title, home_project_id: body.home_project_id },
      key,
      {
        scope: 'POST /canvas/templates/apply',
        body: { template_id: id, ...body },
        fill: async (tx, documentId) => {
          // Again inside the write: it may have been taken down since it was read.
          await this.one(tx, id);
          await this.docs.copyElements(tx, id, documentId, actor.userId);
        },
      },
    );
  }

  /**
   * The caller's board poured into the empty places of one of their canvases. Without `apply` nothing
   * is written. A place someone filled is never touched, and an item already on the canvas is not
   * placed again, so asking twice does not double anything.
   */
  async fill(actor: UserActor, id: string, body: CanvasSlotFill): Promise<CanvasSlotFillResult> {
    await this.assertOn();
    await this.docs.assertOn();
    const { doc } = await this.docs.access(this.db, actor.userId, id, 'edit');
    const elements = await this.docs.elementsOf(this.db, id);
    // A stand-in was written together with its place. Anything put there later is the member's own.
    const added = new Set(
      (
        (await this.db.execute(sql`
          SELECT c.id FROM canvas_elements c JOIN canvas_elements p ON p.id = c.parent_id
           WHERE c.document_id = ${id} AND c.deleted_at IS NULL AND c.created_at <> p.created_at`)) as unknown as {
          id: string;
        }[]
      ).map((r) => r.id),
    );
    const slots = elements.flatMap((e) => {
      if (e.type !== 'frame' || e.locked || e.hidden) return [];
      const slot = CanvasSlot.safeParse(e.props.slot);
      if (!slot.success) return [];
      const inside = elements.filter((c) => c.parent_id === e.id);
      return [
        {
          id: e.id,
          hint: slot.data.kind_hint,
          order: slot.data.order,
          empty:
            inside.length === 0 ||
            (slot.data.placeholder === true && !inside.some((c) => added.has(c.id))),
          element: e,
          slot: slot.data,
          inside,
        },
      ];
    });
    const { ops_per_batch } = await this.settings.get(
      SETTING.canvasLimits.key,
      SETTING.canvasLimits.schema,
    );
    const assignments = scene
      .fillSlots(slots, await this.boardItems(actor.userId, body.board_id, elements))
      .slice(0, Math.floor(ops_per_batch / OPS_PER_SLOT));
    const answer = {
      assignments,
      slots_left: slots.filter((s) => s.empty && s.hint !== 'text').length - assignments.length,
    };
    if (!body.apply || !assignments.length) return { ...answer, result: null };

    const ops: CanvasOp[] = [];
    const trusted = new Set<string>();
    for (const a of assignments) {
      const { element, slot, inside } = slots.find((s) => s.id === a.slot_id)!;
      const got = await this.docs.boardItemElement(actor, doc, a.item_id, element.id);
      for (const f of got.trusted) trusted.add(f);
      // The place is written too, so two people filling it at once is a conflict and not two pictures.
      ops.push({
        op: 'update',
        id: element.id,
        fields: { props: { ...element.props, slot: { ...slot, placeholder: false } } },
      });
      for (const c of inside) ops.push({ op: 'delete', id: c.id });
      got.elements.forEach((e, i) =>
        ops.push({
          op: 'create',
          element: { ...e, ...scene.fitInside(element, e), id: randomUUID(), z: i + 1 },
        }),
      );
    }
    return {
      ...answer,
      result: await this.docs.applyBatch(actor, id, { base_version: doc.version, ops }, trusted),
    };
  }

  /** The caller's board items that can go on a canvas now and are not on this one, in board order. */
  private async boardItems(
    me: string,
    boardId: string,
    elements: readonly CanvasElement[],
  ): Promise<scene.FillItem[]> {
    const rows = (await this.db.execute(sql`
      SELECT i.id, i.kind::text AS kind, i.product_id, i.swatch->>'hex' AS hex, p.id IS NOT NULL AS product_ok,
             CASE WHEN i.portfolio_image_id IS NOT NULL THEN ie.file_id
                  WHEN i.studio_design_id IS NOT NULL THEN lde.file_id
                  WHEN i.ai_run_output_id IS NOT NULL THEN o.file_id
                  ELSE i.file_id END AS file_id
        FROM boards b
        LEFT JOIN board_items i ON i.board_id = b.id
        LEFT JOIN ideas_eligible ie ON ie.idea_id = i.portfolio_image_id
        LEFT JOIN ai_run_outputs o ON o.id = i.ai_run_output_id
        LEFT JOIN library_designs_eligible lde ON lde.design_id = i.studio_design_id
        LEFT JOIN catalogue_products p ON p.id = i.product_id AND p.status = 'active'
       WHERE b.id = ${boardId} AND b.owner_user_id = ${me} AND b.deleted_at IS NULL
       ORDER BY i.sort_order, i.id`)) as unknown as {
      id: string | null;
      kind: string;
      product_id: string | null;
      hex: string | null;
      product_ok: boolean;
      file_id: string | null;
    }[];
    if (!rows.length) throw new ApiError('NOT_FOUND');
    const here = new Set(
      elements.flatMap((e) =>
        [e.props.board_item_id, e.props.product_id, e.props.hex].filter(
          (v): v is string => typeof v === 'string',
        ),
      ),
    );
    return rows.flatMap((r): scene.FillItem[] => {
      if (!r.id || here.has(r.id)) return [];
      if (r.hex && /^#[0-9a-f]{6}$/i.test(r.hex))
        return here.has(r.hex.toLowerCase())
          ? []
          : [
              {
                id: r.id,
                hint: r.kind === 'material_swatch' ? 'material_swatch' : 'colour_swatch',
              },
            ];
      if (r.product_id)
        return r.product_ok && !here.has(r.product_id) ? [{ id: r.id, hint: 'product' }] : [];
      return r.file_id ? [{ id: r.id, hint: 'image' }] : [];
    });
  }
}
