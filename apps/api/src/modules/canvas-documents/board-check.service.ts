import { Inject, Injectable, Logger } from '@nestjs/common';
import { RoomType, type BoardCheckBody, type BoardCheckResult } from '@tatva/contracts';
import { scene } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { memberVisible, permissionCurrent } from '../catalogue/catalogue-rules';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { CanvasDocumentsService } from './canvas-documents.service';

const json = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOf = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v.toLowerCase() : null);

interface ElementRow {
  id: string;
  type: string;
  parent_id: string | null;
  hidden: boolean;
  file_id: string | null;
  props: unknown;
}

/**
 * SMC-09 (F-65): gathers the facts about one canvas and hands them to `scene.checkBoard`, which is
 * pure. This service only reads: it writes no element, no version and no result. It reads nothing
 * but the document's own elements and the files, board items and products those elements name.
 */
@Injectable()
export class BoardCheckService {
  private readonly log = new Logger(BoardCheckService.name);

  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly features: FeatureFlagsService,
    private readonly settings: SettingsService,
    private readonly docs: CanvasDocumentsService,
  ) {}

  private get db() {
    return this.handle.db;
  }

  async check(actor: UserActor, id: string, body: BoardCheckBody): Promise<BoardCheckResult> {
    if (!(await this.features.isOn('smc_board_check'))) throw new ApiError('FEATURE_OFF');
    const { doc } = await this.docs.access(this.db, actor.userId, id, 'view');
    const rows = (await this.db.execute(sql`
      SELECT id, type, parent_id, hidden, file_id, props FROM canvas_elements
       WHERE document_id = ${id} AND deleted_at IS NULL ORDER BY id`)) as unknown as ElementRow[];
    const read = rows.map((r) => ({
      ...r,
      props: json<Record<string, unknown> | null>(r.props) ?? {},
    }));
    const [files, products, withdrawn, borrowed, room_type, essentials, phash] = await Promise.all([
      this.files(id),
      this.products(id),
      this.withdrawnPictures(id),
      this.borrowedItems(id),
      this.roomType(doc.source_board_id, body.room_type),
      this.settings.getOptional(
        SETTING.boardCheckEssentials.key,
        SETTING.boardCheckEssentials.schema,
      ),
      this.settings.get(SETTING.phashHammingMax.key, SETTING.phashHammingMax.schema),
    ]);

    const elements = read.map((r): scene.BoardElementFact => {
      const p = r.props;
      const source = p.source as { kind?: string } | undefined;
      const text = (v: unknown) => (typeof v === 'string' ? v : null);
      return {
        id: r.id,
        type: r.type,
        parent_id: r.parent_id,
        hidden: r.hidden,
        file_id: r.file_id ?? uuidOf(p.file_id),
        product_id: uuidOf(p.product_id),
        picture_withdrawn: withdrawn.has(r.id),
        made_with_ai: p.made_with_ai === true,
        generated: p.generated != null,
        credit: text(p.credit),
        third_party: source?.kind === 'collection_item' || borrowed.has(r.id),
        hex: text(p.hex),
        decor: p.decor === true,
        frame_style: text(p.frame_style),
      };
    });
    const result = scene.checkBoard(
      { elements, files, products, room_type },
      {
        off_palette_delta_e: scene.OFF_PALETTE_DELTA_E,
        phash_hamming_max: phash,
        essentials: essentials ?? scene.BOARD_ESSENTIALS_DEFAULT,
      },
    );
    // A Tatva AI picture without its label should not exist: say so in the log, by element id only.
    for (const f of result.findings)
      if (f.kind === 'tatva_ai_unlabelled')
        this.log.warn({ elementId: f.element_ids[0] }, 'Tatva AI picture without its label');
    return { ...result, room_type };
  }

  /** The room asked for, else the room of the board this canvas was made from, else unknown. */
  private async roomType(boardId: string | null, asked: RoomType | undefined) {
    if (asked) return asked;
    if (!boardId) return null;
    const [b] = (await this.db.execute(
      sql`SELECT room_type::text AS room_type FROM boards WHERE id = ${boardId} AND deleted_at IS NULL`,
    )) as unknown as { room_type: string | null }[];
    const room = RoomType.safeParse(b?.room_type);
    return room.success ? room.data : null;
  }

  private async files(documentId: string): Promise<Map<string, scene.BoardFileFact>> {
    const rows = (await this.db.execute(sql`
      SELECT f.id, f.source_kind, f.rights IS NOT NULL AS rights_present, f.phash::text AS phash,
             ff.dominant_colours AS colours
        FROM files f LEFT JOIN file_features ff ON ff.file_id = f.id
       WHERE f.id IN (SELECT e.file_id FROM canvas_elements e
                       WHERE e.document_id = ${documentId} AND e.deleted_at IS NULL
                         AND e.file_id IS NOT NULL)`)) as unknown as {
      id: string;
      source_kind: string;
      rights_present: boolean;
      phash: string | null;
      colours: unknown;
    }[];
    return new Map(
      rows.map(({ id, colours, ...f }) => [
        id,
        { ...f, colours: json<{ hex: string; weight: number }[] | null>(colours) ?? [] },
      ]),
    );
  }

  /** Category and today's visibility, by the same rules every member catalogue read uses. */
  private async products(documentId: string): Promise<Map<string, scene.BoardProductFact>> {
    const rows = (await this.db.execute(sql`
      SELECT p.id, p.category,
             (p.status = 'active' AND m.status = 'active' AND ${memberVisible('p')}) AS visible
        FROM catalogue_products p JOIN catalogue_makers m ON m.id = p.maker_id
       WHERE p.id::text IN (SELECT lower(e.props->>'product_id') FROM canvas_elements e
                             WHERE e.document_id = ${documentId} AND e.deleted_at IS NULL
                               AND e.type = 'product')`)) as unknown as ({
      id: string;
    } & scene.BoardProductFact)[];
    return new Map(rows.map(({ id, ...p }) => [id, p]));
  }

  /** Product cards whose picture has no permission on file today. */
  private async withdrawnPictures(documentId: string): Promise<Set<string>> {
    const rows = (await this.db.execute(sql`
      SELECT e.id FROM canvas_elements e
       WHERE e.document_id = ${documentId} AND e.deleted_at IS NULL AND e.type = 'product'
         AND e.file_id IS NOT NULL
         AND NOT EXISTS (
               SELECT 1 FROM catalogue_product_images pi
                 JOIN catalogue_source_permissions cp ON cp.id = pi.permission_id
                WHERE pi.product_id::text = lower(e.props->>'product_id')
                  AND pi.file_id = e.file_id
                  AND ${permissionCurrent('cp')})`)) as unknown as { id: string }[];
    return new Set(rows.map((r) => r.id));
  }

  /** Elements placed from a board item that was someone else's idea or a library design. */
  private async borrowedItems(documentId: string): Promise<Set<string>> {
    const rows = (await this.db.execute(sql`
      SELECT e.id FROM canvas_elements e
        JOIN board_items i ON i.id::text = lower(e.props->>'board_item_id')
       WHERE e.document_id = ${documentId} AND e.deleted_at IS NULL AND e.type = 'image'
         AND (i.portfolio_image_id IS NOT NULL OR i.studio_design_id IS NOT NULL)`)) as unknown as {
      id: string;
    }[];
    return new Set(rows.map((r) => r.id));
  }
}
