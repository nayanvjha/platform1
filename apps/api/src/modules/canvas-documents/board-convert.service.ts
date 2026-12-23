import { Inject, Injectable } from '@nestjs/common';
import { PAGE, PAGE_MARGIN, scene } from '@tatva/core';
import {
  CLIENT_FEATURE,
  type MoodboardBoardStub,
  type MoodboardFromBoardResult,
  type MoodboardList,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { clientHasFeature } from '../../common/request-context';
import { DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { insertSceneElements } from './canvas-brief';
import { CanvasDocumentsService, type DocRow } from './canvas-documents.service';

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

type NewElement = Omit<scene.SceneElement, 'version'>;
const TEXT_COLOURS = new Set([
  'ink',
  'muted',
  'accent',
  'sage',
  'clay',
  'sand',
  'sky',
  'rose',
  'white',
]);

/** A board label as canvas text: the board's fonts and sizes mapped onto the canvas's own words. */
export function labelProps(p: scene.BoardPlacementLike): Record<string, unknown> {
  const size = p.size === 'title' || p.size === 'display' ? 'l' : p.size === 'eyebrow' ? 's' : 'm';
  const align =
    p.align === 'centre' || p.align === 'center'
      ? 'centre'
      : p.align === 'right'
        ? 'right'
        : 'left';
  return {
    text: (p.text ?? '').slice(0, 5000),
    font: p.font === 'spectral' || p.font === 'display' ? 'display' : 'body',
    size,
    colour: p.colour && TEXT_COLOURS.has(p.colour) ? p.colour : 'ink',
    align,
  };
}

/**
 * MB-01 (`mvx_moodboard_entry`): an old board becomes its moodboard on first open, once. The same
 * mapping as the J-56 batch job (`apps/worker/src/content/canvas-board-migration.ts`, through
 * `scene.boardToElements`) for the page and the boxes, and each item through the same rules as
 * importing it by hand (`boardItemElement`): eligible sources only, credits, Tatva AI marks; an item
 * that may not be shown is skipped and listed. A board that was never arranged gets its items in a grid.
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
                     ORDER BY e.z, e.id LIMIT 5) s), '{}') AS swatches,
                 EXISTS (SELECT 1 FROM canvas_elements e
                          WHERE e.document_id = d.id AND e.deleted_at IS NULL AND NOT e.hidden
                            AND e.props ->> 'made_with_ai' = 'true') AS tatva_ai
            FROM canvas_documents d
           WHERE d.id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)::uuid)`)) as unknown as {
          document_id: string;
          file_ids: string[];
          swatches: string[];
          tatva_ai: boolean;
        }[])
      : [];
    return {
      ...list,
      previews: looks
        .filter((l) => l.file_ids.length || l.swatches.length)
        .map((l) => ({
          document_id: l.document_id,
          file_ids: l.file_ids,
          swatches: l.swatches,
          ...(l.tatva_ai && clientHasFeature(CLIENT_FEATURE.moodboardCards)
            ? { tatva_ai: true }
            : {}),
        })),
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
    // Read and resolve first, outside the write (the import rules read with the shared handle, as the
    // template fill does); the write then locks the board and makes the document once.
    const [board] = (await this.db.execute(sql`
      SELECT b.id, b.name, c.orientation, c.placements,
             (SELECT a.project_id FROM project_assets a
                JOIN home_projects hp ON hp.id = a.project_id AND hp.deleted_at IS NULL
               WHERE a.board_id = b.id AND a.deleted_at IS NULL AND hp.owner_user_id = b.owner_user_id
               ORDER BY a.created_at LIMIT 1) AS project_id
        FROM boards b LEFT JOIN board_canvases c ON c.board_id = b.id
       WHERE b.id = ${boardId} AND b.owner_user_id = ${me} AND b.deleted_at IS NULL`)) as unknown as BoardHead[];
    if (!board) throw new ApiError('BOARD_NOT_FOUND');
    const items = (await this.db.execute(sql`
        SELECT id, coalesce(nullif(snapshot ->> 'title', ''), label_text) AS title FROM board_items WHERE board_id = ${boardId}
         ORDER BY sort_order, created_at`)) as unknown as {
      id: string;
      title: string | null;
    }[];
    const itemIds = items.map((r) => r.id);
    const kept = new Map(items.map((r) => [r.id, r.title]));
    // The name the member's board already shows for it, as an import keeps it (`withSource`).
    const named = (p: scene.BoardPlacementLike) => {
      const title = ((p.item_id && kept.get(p.item_id)) || '').trim().slice(0, 200);
      return title && clientHasFeature(CLIENT_FEATURE.moodboardCards) ? { title } : {};
    };
    const present = new Set(itemIds);
    const saved = json<scene.BoardPlacementLike[] | null>(board.placements);
    const arranged = board.orientation !== null && saved !== null;
    const placements = arranged ? saved : gridPlacements(itemIds);
    const page = PAGE[arranged ? board.orientation! : 'portrait'];
    // The import rules need a document; this one is made below with the same project and owner.
    const draft: DocRow = {
      id: randomUUID(),
      project_id: board.project_id,
      owner_user_id: me,
      title: board.name.slice(0, 120),
      kind: 'board_a4',
      source_board_id: boardId,
      version: 1,
      updated_at: new Date(),
      element_count: 0,
    };

    // With the interior tools on, every item goes through the full import rules; off, those rules
    // refuse every board item, so only what needs no licence check is carried: notes, swatches and
    // the member's own photos. Everything else is listed as unavailable.
    const interior = await this.features.isOn('canvas_interior_tools');

    // One A4 frame of the board's page size; each placement keeps its box inside it.
    const frame = randomUUID();
    const made: NewElement[] = [
      {
        id: frame,
        type: 'frame',
        parent_id: null,
        z: 0,
        x: 0,
        y: 0,
        w: page.w,
        h: page.h,
        rotation: 0,
        props: { name: 'A4 page', clip: true },
        locked: false,
      },
    ];
    const skipped: MoodboardFromBoardResult['skipped'] = [];
    for (const [i, p] of placements.entries()) {
      const base = {
        id: randomUUID(),
        parent_id: frame,
        z: i + 1,
        x: p.x,
        y: p.y,
        w: p.w,
        h: p.h,
        rotation: p.rotation ?? 0,
        locked: false,
      };
      if (p.kind === 'label') {
        made.push({ ...base, type: 'text', props: labelProps(p) });
        continue;
      }
      if (p.kind !== 'item' || !p.item_id || !present.has(p.item_id)) {
        skipped.push({ placement_id: p.id, reason: 'item_gone', ...named(p) });
        continue;
      }
      // The same rules as importing the item by hand: eligible sources only, credits locked,
      // Tatva AI marked, notes as notes, swatches as swatches, products through the catalogue.
      try {
        const got = interior
          ? await this.docs.boardItemElement(actor, draft, p.item_id, frame)
          : await this.plainItem(me, p.item_id);
        const el = got.elements[0];
        if (!el) {
          skipped.push({ placement_id: p.id, reason: 'unavailable', ...named(p) });
          continue;
        }
        const picture = el.type === 'image' || el.type === 'product';
        made.push({
          ...base,
          type: el.type,
          props: {
            ...el.props,
            ...(picture ? { crop: p.crop ?? null, caption: p.caption ?? el.props.caption } : {}),
          },
        });
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        skipped.push({ placement_id: p.id, reason: 'unavailable', ...named(p) });
      }
    }

    return this.db.transaction(async (tx) => {
      // The board row is locked so two taps at once wait for each other instead of racing the index.
      const [locked] = (await tx.execute(sql`
        SELECT b.id FROM boards b
         WHERE b.id = ${boardId} AND b.owner_user_id = ${me} AND b.deleted_at IS NULL
         FOR UPDATE OF b`)) as unknown as { id: string }[];
      if (!locked) throw new ApiError('BOARD_NOT_FOUND');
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
      await insertSceneElements(tx, documentId, made, me);
      return {
        document_id: documentId,
        created: true,
        skipped,
      };
    });
  }

  /** A board item that needs no licence check (a note, a swatch, the caller's own photo), else none. */
  private async plainItem(
    me: string,
    itemId: string,
  ): Promise<{ elements: { type: NewElement['type']; props: Record<string, unknown> }[] }> {
    const [b] = (await this.db.execute(sql`
      SELECT i.note_text, i.label_text, i.swatch, f.id AS own_file
        FROM board_items i JOIN boards b ON b.id = i.board_id
        LEFT JOIN files f ON f.id = i.file_id AND f.owner_user_id = ${me} AND f.deleted_at IS NULL
       WHERE i.id = ${itemId} AND b.owner_user_id = ${me} AND b.deleted_at IS NULL
         AND i.portfolio_image_id IS NULL AND i.studio_design_id IS NULL
         AND i.ai_run_output_id IS NULL AND i.product_id IS NULL`)) as unknown as {
      note_text: string | null;
      label_text: string | null;
      swatch: unknown;
      own_file: string | null;
    }[];
    if (!b) return { elements: [] };
    const sw = json<{ hex?: string; name?: string } | null>(b.swatch);
    if (sw?.hex && /^#[0-9a-f]{6}$/i.test(sw.hex))
      return {
        elements: [
          {
            type: 'swatch',
            props: { hex: sw.hex.toLowerCase(), name: (sw.name ?? sw.hex).slice(0, 120) },
          },
        ],
      };
    if (b.own_file)
      return {
        elements: [
          {
            type: 'image',
            props: {
              file_id: b.own_file,
              status: 'ready',
              board_item_id: itemId,
              source: { kind: 'board_item', id: itemId },
            },
          },
        ],
      };
    const text = b.note_text ?? b.label_text;
    return text
      ? { elements: [{ type: 'sticky', props: { text: text.slice(0, 2000) } }] }
      : { elements: [] };
  }
}
