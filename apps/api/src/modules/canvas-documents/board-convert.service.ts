import { Inject, Injectable } from '@nestjs/common';
import { PAGE, PAGE_MARGIN, scene } from '@tatva/core';
import type { MoodboardBoardStub, MoodboardFromBoardResult, MoodboardList } from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { UserActor } from '../../common/access/current-user.decorator';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { CanvasDocumentsService } from './canvas-documents.service';

const iso = (v: string | Date) => new Date(v).toISOString().replace(/\.\d{3}Z$/, '.000Z');
const json = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));
/** A board with no saved page gets its items laid out in this many columns (MB-01). */
const GRID_COLUMNS = 3;
const GRID_GAP = 16;
/** No more items than a board page may hold (`limits.boards.placements_per_canvas` default). */
const GRID_MAX = 60;

interface BoardHead {
  id: string;
  name: string;
  orientation: 'landscape' | 'portrait' | null;
  placements: unknown;
  project_id: string | null;
}

interface ItemRow {
  id: string;
  kind: string;
  file_id: string | null;
  product_id: string | null;
  note_text: string | null;
  swatch: unknown;
}

/** A board item laid out in a grid on a portrait page, for a board that was never arranged. */
export function gridPlacements(itemIds: readonly string[]): scene.BoardPlacementLike[] {
  const page = PAGE.portrait;
  const cell = (page.w - 2 * PAGE_MARGIN - (GRID_COLUMNS - 1) * GRID_GAP) / GRID_COLUMNS;
  return itemIds.slice(0, GRID_MAX).map((item_id, i) => ({
    id: `grid-${i}`,
    kind: 'item' as const,
    item_id,
    x: PAGE_MARGIN + (i % GRID_COLUMNS) * (cell + GRID_GAP),
    y: PAGE_MARGIN + Math.floor(i / GRID_COLUMNS) * (cell + GRID_GAP),
    w: cell,
    h: cell,
  }));
}

/**
 * MB-01 (`mvx_moodboard_entry`): an old board becomes its moodboard on first open, once. The same
 * mapping as the J-56 batch job (`apps/worker/src/content/canvas-board-migration.ts`, through
 * `scene.boardToElements`), on demand and for the caller's own board only. Notes become sticky notes
 * and colour and material swatches become swatches; a board that was never arranged gets its items in a grid.
 * The board and its items are only read. `source_board_id` is unique, so a retry or a second device
 * gets the same document back.
 */
@Injectable()
export class BoardConvertService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly docs: CanvasDocumentsService,
    private readonly features: FeatureFlagsService,
    private readonly settings: SettingsService,
  ) {}

  private get db() {
    return this.handle.db;
  }

  private async assertOn(): Promise<void> {
    await this.docs.assertOn();
    await this.features.assertOn('mvx_moodboard_entry', () => new ApiError('FEATURE_OFF'));
  }

  private async boardsOn(): Promise<boolean> {
    const flag = await this.settings.get(SETTING.boardsFeatures.key, SETTING.boardsFeatures.schema);
    return flag.enabled;
  }

  /** `GET /canvas/documents?include=boards`: the plain list plus the caller's boards not yet moodboards. */
  async listWithBoards(actor: UserActor): Promise<MoodboardList> {
    const list = await this.docs.list(actor);
    if (!(await this.features.isOn('mvx_moodboard_entry')) || !(await this.boardsOn())) return list;
    const rows = (await this.db.execute(sql`
      SELECT b.id, b.name, b.room_type::text AS room_type, b.last_edited_at,
             (SELECT count(*)::int FROM board_items i WHERE i.board_id = b.id) AS item_count
        FROM boards b
       WHERE b.owner_user_id = ${actor.userId} AND b.deleted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM canvas_documents d
                          WHERE d.source_board_id = b.id AND d.deleted_at IS NULL)
       ORDER BY b.last_edited_at DESC, b.id DESC
       LIMIT 200`)) as unknown as {
      id: string;
      name: string;
      room_type: MoodboardBoardStub['room_type'];
      last_edited_at: string | Date;
      item_count: number;
    }[];
    const ids = list.data.map((d) => d.id);
    const looks = ids.length
      ? ((await this.db.execute(sql`
          SELECT d.id AS document_id,
                 coalesce((SELECT array_agg(p.file_id::text) FROM (
                    SELECT e.file_id FROM canvas_elements e
                     WHERE e.document_id = d.id AND e.deleted_at IS NULL AND NOT e.hidden
                       AND e.file_id IS NOT NULL AND e.type IN ('image', 'product')
                     ORDER BY e.z DESC, e.id LIMIT 4) p), '{}') AS file_ids,
                 coalesce((SELECT array_agg(s.hex) FROM (
                    SELECT lower(e.props ->> 'hex') AS hex FROM canvas_elements e
                     WHERE e.document_id = d.id AND e.deleted_at IS NULL AND NOT e.hidden
                       AND e.type = 'swatch' AND e.props ->> 'hex' ~* '^#[0-9a-f]{6}$'
                     ORDER BY e.z, e.id LIMIT 5) s), '{}') AS swatches
            FROM canvas_documents d
           WHERE d.id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)::uuid)`)) as unknown as {
          document_id: string;
          file_ids: string[];
          swatches: string[];
        }[])
      : [];
    return {
      ...list,
      previews: looks
        .filter((l) => l.file_ids.length || l.swatches.length)
        .map((l) => ({ document_id: l.document_id, file_ids: l.file_ids, swatches: l.swatches })),
      board_stubs: rows.map((r) => ({
        kind: 'board_stub',
        board_id: r.id,
        title: r.name,
        room_type: r.room_type,
        item_count: Number(r.item_count),
        updated_at: iso(r.last_edited_at),
      })),
    };
  }

  /** `POST /canvas/documents/from-board`. */
  async fromBoard(actor: UserActor, boardId: string): Promise<MoodboardFromBoardResult> {
    await this.assertOn();
    if (!(await this.boardsOn())) throw new ApiError('BOARD_NOT_FOUND');
    const me = actor.userId;
    return this.db.transaction(async (tx) => {
      // The board row is locked so two taps at once wait for each other instead of racing the index.
      const [board] = (await tx.execute(sql`
        SELECT b.id, b.name, c.orientation, c.placements,
               (SELECT a.project_id FROM project_assets a
                  JOIN home_projects hp ON hp.id = a.project_id AND hp.deleted_at IS NULL
                 WHERE a.board_id = b.id AND a.deleted_at IS NULL AND hp.owner_user_id = b.owner_user_id
                 ORDER BY a.created_at LIMIT 1) AS project_id
          FROM boards b LEFT JOIN board_canvases c ON c.board_id = b.id
         WHERE b.id = ${boardId} AND b.owner_user_id = ${me} AND b.deleted_at IS NULL
         FOR UPDATE OF b`)) as unknown as BoardHead[];
      if (!board) throw new ApiError('BOARD_NOT_FOUND');

      const [existing] = (await tx.execute(sql`
        SELECT id, deleted_at FROM canvas_documents WHERE source_board_id = ${boardId}`)) as unknown as {
        id: string;
        deleted_at: string | Date | null;
      }[];
      if (existing && !existing.deleted_at)
        return { document_id: existing.id, created: false, skipped: [] };
      // The member deleted the moodboard made from this board: the board may make a fresh one.
      if (existing)
        await tx.execute(
          sql`UPDATE canvas_documents SET source_board_id = NULL WHERE id = ${existing.id}`,
        );

      const items = (await tx.execute(sql`
        SELECT i.id, i.kind::text AS kind, i.product_id, i.note_text, i.swatch,
               coalesce(i.file_id, pi.file_id, o.file_id, sd.file_id) AS file_id
          FROM board_items i
          LEFT JOIN portfolio_images pi ON pi.id = i.portfolio_image_id
          LEFT JOIN studio_designs sd ON sd.id = i.studio_design_id
          LEFT JOIN ai_run_outputs o ON o.id = i.ai_run_output_id
         WHERE i.board_id = ${boardId}
         ORDER BY i.sort_order, i.created_at`)) as unknown as ItemRow[];
      const saved = json<scene.BoardPlacementLike[] | null>(board.placements);
      const arranged = board.orientation !== null && saved !== null;
      const placements = arranged ? saved : gridPlacements(items.map((i) => i.id));
      const page = PAGE[arranged ? board.orientation! : 'portrait'];
      const byId = new Map(items.map((i) => [i.id, i]));
      const { elements, skipped } = scene.boardToElements(
        page,
        placements,
        new Map(
          items.map((i) => [
            i.id,
            {
              kind: i.kind === 'product' ? ('product' as const) : ('image' as const),
              file_id: i.file_id,
              product_id: i.product_id,
            },
          ]),
        ),
        randomUUID,
      );
      const made = elements.map((e) => {
        const ref = e.props.board_item_id;
        const item = typeof ref === 'string' ? byId.get(ref) : undefined;
        if (item?.kind === 'note')
          return {
            ...e,
            type: 'sticky' as const,
            props: { text: (item.note_text ?? '').slice(0, 2000) },
          };
        const swatch = item?.swatch
          ? json<{ hex?: string; name?: string } | null>(item.swatch)
          : null;
        if (swatch?.hex)
          return {
            ...e,
            type: 'swatch' as const,
            props: { hex: swatch.hex, name: (swatch.name ?? swatch.hex).slice(0, 120) },
          };
        return e;
      });

      const [d] = (await tx.execute(sql`
        INSERT INTO canvas_documents (project_id, owner_user_id, title, kind, source_board_id)
        VALUES (${board.project_id}, ${me}, ${board.name.slice(0, 120)}, 'board_a4', ${boardId})
        RETURNING id`)) as unknown as { id: string }[];
      const documentId = d!.id;
      if (board.project_id)
        await tx.execute(sql`
          INSERT INTO project_assets (project_id, kind, canvas_document_id, title, source_kind, provenance, added_by)
          VALUES (${board.project_id}, 'canvas_document', ${documentId}, ${board.name.slice(0, 120)}, 'canvas',
                  '{"origin":"board","linked_by":"member"}'::jsonb, ${me})
          ON CONFLICT DO NOTHING`);
      await this.insert(tx, documentId, made, me);
      return {
        document_id: documentId,
        created: true,
        skipped: skipped.map((placement_id) => ({ placement_id, reason: 'item_gone' as const })),
      };
    });
  }

  private async insert(
    tx: Tx,
    documentId: string,
    elements: ReturnType<typeof scene.boardToElements>['elements'],
    createdBy: string,
  ): Promise<void> {
    if (!elements.length) return;
    const rows = elements.map((e) => ({
      ...e,
      hidden: false,
      file_id: typeof e.props.file_id === 'string' ? e.props.file_id : null,
    }));
    await tx.execute(sql`
      INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, rotation, props, file_id, locked,
                                   hidden, created_by)
      SELECT x.id, ${documentId}, x.parent_id, x.type, x.z, x.x, x.y, x.w, x.h, x.rotation, x.props, x.file_id,
             x.locked, x.hidden, ${createdBy}
        FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS x(
             id uuid, parent_id uuid, type text, z numeric, x float8, y float8, w float8, h float8, rotation real,
             props jsonb, file_id uuid, locked boolean, hidden boolean)`);
  }
}
