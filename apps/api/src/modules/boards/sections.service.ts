import { Inject, Injectable } from '@nestjs/common';
import {
  BOARD_SECTIONS_MAX,
  type BoardFacets,
  type BoardFacetView,
  type BoardItemsMove,
  type BoardSearchBody,
  type BoardSearchResult,
  type BoardSectionCreate,
  type BoardSectionPatch,
  type BoardSections,
  type BoardViewerRole,
  type FiledItem,
  type FileItemInRoom,
  type RoomType,
  type SectionSuggestion,
} from '@tatva/contracts';
import {
  ROOM_LABEL,
  deriveBoardFacets,
  screenText,
  type BoardFacet,
  type BoardFacetItem,
} from '@tatva/core';
import type { Storage } from '@tatva/storage';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { escapeLike } from '../../common/database/like';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { STORAGE } from '../../infra/infra.module';
import { CatalogueBrowseService } from '../catalogue/catalogue-browse.service';
import type { Runner } from '../conversations/conversation-views';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { BoardAccess } from './board-access';
import { likedAspectsOf, textArray } from './boards-search.service';
import { itemColumns, itemJoins, loadItems, toItem, type ItemRow } from './views';

interface SectionRow {
  id: string;
  name: string;
  room_type: RoomType | null;
}
interface PlaceRow {
  id: string;
  section_id: string | null;
}

/** "Teak veneer" and "teak  veneer" are one material. */
const materialSlug = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
const words = (slug: string) => {
  const s = slug.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/**
 * SMC-01: the sections of a board, search inside it and what it is about. The checks are those of
 * every board route (`BoardAccess`), after the `smc_board_sections` switch. PT-05 FR-7: while
 * `mvx_board_collab` is on, anyone on the board reads its sections and an editor manages them, but an
 * editor moves only the items they added. Every change answers the whole list again. No text a person
 * wrote is logged or echoed in an error.
 */
@Injectable()
export class BoardSectionsService {
  constructor(
    private readonly access: BoardAccess,
    private readonly flags: FeatureFlagsService,
    private readonly catalogue: CatalogueBrowseService,
    @Inject(STORAGE) private readonly storage: Storage,
  ) {}

  private get db() {
    return this.access.db.db;
  }

  private async assertOn(): Promise<void> {
    await this.access.assertOn();
    await this.flags.assertOn('smc_board_sections');
  }

  /** The caller's role on the board; a collaborator counts only while `mvx_board_collab` is on. */
  private async roleOn(
    runner: Runner,
    me: string,
    boardId: string,
    min: BoardViewerRole,
  ): Promise<BoardViewerRole> {
    const collab = await this.flags.isOn('mvx_board_collab');
    return (await this.access.accessible(runner, me, boardId, min, collab)).role;
  }

  /** The same for a write, read under the board's lock, so a role just taken away does not count. */
  private async lockedRole(tx: Tx, me: string, boardId: string): Promise<BoardViewerRole> {
    await tx.execute(sql`SELECT 1 FROM boards WHERE id = ${boardId} FOR UPDATE`);
    return this.roleOn(tx, me, boardId, 'editor');
  }

  // ---------------------------------------------------------------------------------------------
  // Reads

  async list(actor: UserActor, boardId: string): Promise<BoardSections> {
    await this.assertOn();
    await this.roleOn(this.db, actor.userId, boardId, 'viewer');
    return this.view(this.db, actor.userId, boardId);
  }

  private async sections(runner: Runner, boardId: string): Promise<SectionRow[]> {
    return (await runner.execute(sql`
      SELECT id, name, room_type FROM board_sections
       WHERE board_id = ${boardId} ORDER BY sort_order, created_at, id`)) as unknown as SectionRow[];
  }

  /** Every item of the board, every kind, in board order. */
  private async places(runner: Runner, boardId: string): Promise<PlaceRow[]> {
    return (await runner.execute(sql`
      SELECT id, section_id FROM board_items
       WHERE board_id = ${boardId} ORDER BY sort_order, created_at, id`)) as unknown as PlaceRow[];
  }

  private async view(runner: Runner, me: string, boardId: string): Promise<BoardSections> {
    const sections = await this.sections(runner, boardId);
    const places = await this.places(runner, boardId);
    const inSection = (s: string | null) =>
      places.filter((p) => p.section_id === s).map((p) => p.id);
    const unsorted = inSection(null);
    const taken = new Set(sections.map((s) => s.name.toLowerCase()));
    const rooms = await this.rooms(runner, me, boardId);

    // The collage takes pictures in the order a person reads the board: section, then item.
    const items = new Map((await loadItems(runner, me, [boardId])).map((i) => [i.id, i]));
    const collage: BoardSections['collage'] = [];
    const groups = [
      ...sections.map((s) => ({ name: s.name, ids: inSection(s.id) })),
      { name: null, ids: unsorted },
    ];
    for (const g of groups)
      for (const itemId of g.ids) {
        const row = items.get(itemId);
        if (collage.length === 4 || !row) continue;
        const item = await toItem(row, this.storage, collage.length === 0 ? 'display' : 'thumb');
        if (item.idea)
          collage.push({ item_id: itemId, image: item.idea.image, section_name: g.name });
      }
    return {
      board_id: boardId,
      sections: sections.map((s) => ({ ...s, item_ids: inSection(s.id) })),
      unsorted_item_ids: unsorted,
      rooms_to_add: rooms.filter((r) => !taken.has(r.name.toLowerCase())).length,
      collage,
    };
  }

  /**
   * The rooms of the home project the board belongs to: the caller's own project, the board's latest
   * link, its newest plan as it is now. Each name once. No project or no plan: no rooms.
   */
  private async rooms(
    runner: Runner,
    me: string,
    boardId: string,
  ): Promise<{ name: string; type: RoomType }[]> {
    if (!(await this.flags.isOn('project_spine'))) return [];
    const rows = (await runner.execute(sql`
      WITH project AS (
        SELECT hp.id FROM project_assets pa JOIN home_projects hp ON hp.id = pa.project_id
         WHERE pa.kind = 'board' AND pa.board_id = ${boardId} AND pa.deleted_at IS NULL
           AND hp.owner_user_id = ${me} AND hp.deleted_at IS NULL
         ORDER BY pa.created_at DESC, pa.id DESC LIMIT 1),
      plan AS (
        SELECT pl.id, pl.current_version FROM home_plans pl JOIN project ON project.id = pl.project_id
         WHERE pl.deleted_at IS NULL AND pl.current_version > 0
         ORDER BY pl.updated_at DESC, pl.id DESC LIMIT 1)
      SELECT r.room->>'name' AS name, r.room->>'type' AS type
        FROM plan JOIN home_plan_versions v ON v.plan_id = plan.id AND v.version = plan.current_version,
             jsonb_array_elements(coalesce(v.scene->'rooms', '[]'::jsonb)) WITH ORDINALITY r(room, n)
       ORDER BY r.n`)) as unknown as { name: string; type: RoomType }[];
    const seen = new Set<string>();
    return rows.filter((r) => {
      const key = r.name.toLowerCase();
      return !seen.has(key) && seen.add(key);
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Changes

  /** One change by the owner or an editor, under the board's lock; answers the list as it now is. */
  private async change(
    actor: UserActor,
    boardId: string,
    work: (tx: Tx, role: BoardViewerRole) => Promise<void>,
  ): Promise<BoardSections> {
    await this.assertOn();
    return this.db.transaction(async (tx) => {
      await work(tx, await this.lockedRole(tx, actor.userId, boardId));
      await this.access.touch(tx, boardId);
      return this.view(tx, actor.userId, boardId);
    });
  }

  private checkName(name: string, others: readonly SectionRow[]): void {
    if (screenText(name) !== null) throw new ApiError('BLOCKED_TEXT');
    if (others.some((s) => s.name.toLowerCase() === name.toLowerCase()))
      throw new ApiError('VALIDATION_FAILED', { field: 'name', rule: 'name_taken' });
  }

  /** FR-7: at most 12. A board that already has more keeps them and gets no new one. */
  private checkRoom(count: number): void {
    if (count > BOARD_SECTIONS_MAX)
      throw new ApiError('VALIDATION_FAILED', { field: 'sections', rule: 'too_many' });
  }

  create(actor: UserActor, boardId: string, body: BoardSectionCreate) {
    return this.change(actor, boardId, async (tx) => {
      const now = await this.sections(tx, boardId);
      this.checkRoom(now.length + 1);
      this.checkName(body.name, now);
      await tx.execute(sql`
        INSERT INTO board_sections (board_id, name, room_type, sort_order)
        VALUES (${boardId}, ${body.name}, ${body.room_type ?? null}, ${now.length})`);
    });
  }

  fromRooms(actor: UserActor, boardId: string) {
    return this.change(actor, boardId, async (tx) => {
      const now = await this.sections(tx, boardId);
      const taken = new Set(now.map((s) => s.name.toLowerCase()));
      const add = (await this.rooms(tx, actor.userId, boardId)).filter(
        (r) => !taken.has(r.name.toLowerCase()),
      );
      if (add.length > 0) this.checkRoom(now.length + add.length);
      for (const [i, room] of add.entries())
        await tx.execute(sql`
          INSERT INTO board_sections (board_id, name, room_type, sort_order)
          VALUES (${boardId}, ${room.name}, ${room.type}, ${now.length + i})`);
    });
  }

  update(actor: UserActor, boardId: string, sectionId: string, body: BoardSectionPatch) {
    return this.change(actor, boardId, async (tx) => {
      const now = await this.sections(tx, boardId);
      const others = now.filter((s) => s.id !== sectionId);
      if (others.length === now.length) throw new ApiError('NOT_FOUND');
      if (body.name !== undefined) {
        this.checkName(body.name, others);
        await tx.execute(
          sql`UPDATE board_sections SET name = ${body.name} WHERE id = ${sectionId}`,
        );
      }
      if (body.position !== undefined) {
        const ids = others.map((s) => s.id);
        ids.splice(Math.min(body.position, ids.length), 0, sectionId);
        await this.number(tx, 'board_sections', ids);
      }
    });
  }

  remove(actor: UserActor, boardId: string, sectionId: string) {
    return this.change(actor, boardId, async (tx) => {
      // The key clears `section_id` on its items; they keep their place on the board.
      const gone = (await tx.execute(sql`
        DELETE FROM board_sections WHERE id = ${sectionId} AND board_id = ${boardId}
        RETURNING id`)) as unknown as { id: string }[];
      if (gone.length === 0) throw new ApiError('NOT_FOUND');
      await this.number(
        tx,
        'board_sections',
        (await this.sections(tx, boardId)).map((s) => s.id),
      );
    });
  }

  move(actor: UserActor, boardId: string, body: BoardItemsMove) {
    return this.change(actor, boardId, async (tx, role) => {
      const to = body.section_id;
      const section = to ? (await this.sections(tx, boardId)).find((s) => s.id === to) : null;
      if (section === undefined) throw new ApiError('NOT_FOUND');
      await this.checkMine(tx, actor.userId, boardId, role, body.item_ids);
      await this.place(tx, boardId, body);
      if (section) await this.nameSection(tx, actor.userId, boardId, body.item_ids, section);
    });
  }

  /** PT-05 FR-1: an editor moves only the items they added; another's reads as not found. */
  private async checkMine(
    tx: Tx,
    me: string,
    boardId: string,
    role: BoardViewerRole,
    itemIds: readonly string[],
  ): Promise<void> {
    if (role === 'owner') return;
    const [row] = (await tx.execute(sql`
      SELECT count(*)::int AS n FROM board_items
       WHERE board_id = ${boardId} AND added_by_user_id = ${me}
         AND id IN (SELECT jsonb_array_elements_text(${JSON.stringify(itemIds)}::jsonb)::uuid)`)) as unknown as {
      n: number;
    }[];
    if (row?.n !== itemIds.length) throw new ApiError('NOT_FOUND');
  }

  /**
   * PT-05 FR-8: the "Recent" line of an item its adder has just filed names the section. The first
   * filing counts; moving it about later does not rewrite what happened.
   */
  private async nameSection(
    tx: Tx,
    me: string,
    boardId: string,
    itemIds: readonly string[],
    section: { id: string; name: string },
  ): Promise<void> {
    await tx.execute(sql`
      UPDATE board_activity
         SET detail = detail || jsonb_build_object('section_id', ${section.id}::text,
                                                   'section_name', ${section.name}::text)
       WHERE board_id = ${boardId} AND actor_user_id = ${me} AND kind = 'items_added'
         AND detail->>'section_id' IS NULL
         AND detail->>'item_id' IN (SELECT jsonb_array_elements_text(${JSON.stringify(itemIds)}::jsonb))`);
  }

  // ---------------------------------------------------------------------------------------------
  // PT-04 save flow v2: the room's section for a saved idea

  private async assertSaveV2(): Promise<void> {
    await this.assertOn();
    await this.flags.assertOn('mvx_save_v2');
  }

  /** The section made from that room, else one named as the room; null when there is none. */
  private roomSection(now: readonly SectionRow[], room: RoomType): SectionRow | null {
    const name = ROOM_LABEL[room].toLowerCase();
    return (
      now.find((s) => s.room_type === room) ??
      now.find((s) => s.name.toLowerCase() === name) ??
      null
    );
  }

  /** GET /boards/{id}/sections/suggest (PT-04 FR-1, FR-4): the owner or an editor, 404 while off. */
  async suggestFor(actor: UserActor, boardId: string, room: RoomType): Promise<SectionSuggestion> {
    await this.assertSaveV2();
    await this.roleOn(this.db, actor.userId, boardId, 'editor');
    const now = await this.sections(this.db, boardId);
    const hit = this.roomSection(now, room);
    if (hit) return { section: { id: hit.id, name: hit.name }, create_name: null };
    return {
      section: null,
      create_name: now.length >= BOARD_SECTIONS_MAX ? null : ROOM_LABEL[room],
    };
  }

  /**
   * POST /boards/{id}/sections/file-item (PT-04 FR-4): the item goes to the end of the room's
   * section, which is made first (named as the room, unique on the board) when there is none.
   */
  async fileInRoom(actor: UserActor, boardId: string, body: FileItemInRoom): Promise<FiledItem> {
    await this.assertSaveV2();
    return this.db.transaction(async (tx) => {
      const role = await this.lockedRole(tx, actor.userId, boardId);
      const now = await this.sections(tx, boardId);
      let hit = this.roomSection(now, body.room_type);
      let created = false;
      if (!(await this.places(tx, boardId)).some((p) => p.id === body.item_id))
        throw new ApiError('NOT_FOUND');
      await this.checkMine(tx, actor.userId, boardId, role, [body.item_id]);
      if (!hit) {
        this.checkRoom(now.length + 1);
        const name = ROOM_LABEL[body.room_type];
        const [row] = (await tx.execute(sql`
          INSERT INTO board_sections (board_id, name, room_type, sort_order)
          VALUES (${boardId}, ${name}, ${body.room_type}, ${now.length})
          RETURNING id, name, room_type`)) as unknown as SectionRow[];
        hit = row!;
        created = true;
      }
      await this.place(tx, boardId, { item_ids: [body.item_id], section_id: hit.id });
      await this.nameSection(tx, actor.userId, boardId, [body.item_id], hit);
      await this.access.touch(tx, boardId);
      return { section: { id: hit.id, name: hit.name }, created };
    });
  }

  /** Puts items in a section (or "Unsorted"), before an item or at the section's end. */
  private async place(
    tx: Tx,
    boardId: string,
    body: { item_ids: readonly string[]; section_id: string | null; before_item_id?: string },
  ): Promise<void> {
    const to = body.section_id;
    const places = await this.places(tx, boardId);
    const here = new Set(places.map((p) => p.id));
    if (body.item_ids.some((i) => !here.has(i))) throw new ApiError('NOT_FOUND');
    const moving = new Set(body.item_ids);
    const rest = places.filter((p) => !moving.has(p.id));
    let at: number;
    if (body.before_item_id) {
      at = rest.findIndex((p) => p.id === body.before_item_id && p.section_id === to);
      if (at < 0) throw new ApiError('NOT_FOUND');
    } else {
      // After the section's last item; a section with none takes the end of the board.
      const last = rest.findLastIndex((p) => p.section_id === to);
      at = last < 0 ? rest.length : last + 1;
    }
    const ids = rest.map((p) => p.id);
    ids.splice(at, 0, ...body.item_ids);
    await tx.execute(sql`
      UPDATE board_items SET section_id = ${to}
       WHERE board_id = ${boardId}
         AND id IN (SELECT jsonb_array_elements_text(${JSON.stringify(body.item_ids)}::jsonb)::uuid)`);
    await this.number(tx, 'board_items', ids);
  }

  /** Numbers the rows 0, 1, 2 in this order; rows already in place are left alone. */
  private async number(tx: Tx, table: 'board_items' | 'board_sections', ids: readonly string[]) {
    await tx.execute(sql`
      UPDATE ${sql.raw(table)} t SET sort_order = o.n - 1
        FROM jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb) WITH ORDINALITY o(id, n)
       WHERE t.id = o.id::uuid AND t.sort_order <> o.n - 1`);
  }

  // ---------------------------------------------------------------------------------------------
  // Search and facets

  /**
   * Items of this board that match everything asked for. The words may be in a note, a name, a title,
   * the item's section or what was liked about it (PT-06 FR-8). A board holds few items, so the text is a
   * plain search inside the board and needs no index.
   */
  async search(
    actor: UserActor,
    boardId: string,
    body: BoardSearchBody,
  ): Promise<BoardSearchResult> {
    await this.assertOn();
    await this.access.owned(this.db, actor.userId, boardId);
    const like = body.q ? `%${escapeLike(body.q)}%` : null;
    const rows = (await this.db.execute(sql`
      SELECT i.id, i.kind::text AS kind, i.section_id,
             ${
               like === null
                 ? sql`true`
                 : sql`(concat_ws(E'\n', i.note_text, i.label_text, i.item_note, i.swatch->>'name',
                                  i.snapshot->>'title', i.snapshot->>'professional_name') ILIKE ${like}
                        OR EXISTS (SELECT 1 FROM catalogue_products p
                                    WHERE p.id = i.product_id AND p.name ILIKE ${like})
                        OR EXISTS (SELECT 1 FROM board_sections s
                                    WHERE s.id = i.section_id AND s.name ILIKE ${like})
                        OR i.liked_aspects && ${textArray(likedAspectsOf(body.q!))})`
             } AS said
        FROM board_items i WHERE i.board_id = ${boardId}
       ORDER BY i.sort_order, i.created_at, i.id`)) as unknown as {
      id: string;
      kind: string;
      section_id: string | null;
      said: boolean;
    }[];
    const about =
      body.colour_families?.length || body.materials?.length
        ? new Map((await this.about(actor.userId, boardId)).items.map((i) => [i.item_id, i]))
        : null;
    const any = (wanted: readonly string[] | undefined, has: readonly string[] | undefined) =>
      !wanted?.length || wanted.some((w) => has?.includes(w));
    return {
      board_id: boardId,
      item_ids: rows
        .filter(
          (r) =>
            r.said &&
            (!body.kinds?.length || (body.kinds as string[]).includes(r.kind)) &&
            (!body.section_ids?.length || body.section_ids.includes(r.section_id)) &&
            any(body.colour_families, about?.get(r.id)?.colour_families) &&
            any(body.materials, about?.get(r.id)?.materials),
        )
        .map((r) => r.id),
    };
  }

  /** SMC-02: the style and room slugs of the caller's own board, for putting templates in order. */
  async stylesAndRooms(
    me: string,
    boardId: string,
  ): Promise<{ styles: string[]; rooms: string[] }> {
    await this.access.owned(this.db, me, boardId);
    const found = deriveBoardFacets((await this.about(me, boardId)).items);
    return { styles: found.styles.map((f) => f.slug), rooms: found.rooms.map((f) => f.slug) };
  }

  async facets(actor: UserActor, boardId: string): Promise<BoardFacets> {
    await this.assertOn();
    await this.access.owned(this.db, actor.userId, boardId);
    const { items, labels } = await this.about(actor.userId, boardId);
    const found = deriveBoardFacets(items);
    const named = (kind: keyof typeof found) =>
      found[kind].map((f: BoardFacet): BoardFacetView => ({
        ...f,
        label: labels.get(`${kind}:${f.slug}`) ?? words(f.slug),
      }));
    return {
      board_id: boardId,
      styles: named('styles'),
      rooms: named('rooms'),
      colour_families: named('colour_families'),
      materials: named('materials'),
    };
  }

  /**
   * What each item says about itself, from stored facts only: an idea's project (its styles and
   * room) and the colours measured from its photo, a library design's room, a product's styles and
   * materials, and the owner's own material swatches. A source that is gone, hidden or blocked says
   * nothing, so a board never tells its owner about work they can no longer see. A draft style is
   * not shown anywhere, so it is not counted.
   */
  private async about(
    me: string,
    boardId: string,
  ): Promise<{ items: BoardFacetItem[]; labels: Map<string, string> }> {
    type Named = { slug: string; name: string };
    const rows = (await this.db.execute(sql`
      SELECT x.*,
             CASE WHEN x.available THEN (
               SELECT json_agg(json_build_object('slug', s.slug, 'name', s.name) ORDER BY s.slug)
                 FROM portfolio_project_styles ps JOIN styles s ON s.id = ps.style_id
                WHERE ps.project_id = x.project_id AND s.status = 'active') END AS styles,
             CASE WHEN x.available THEN (SELECT p.room_type::text FROM portfolio_projects p
                                          WHERE p.id = x.project_id)
                  WHEN x.library_ok THEN (SELECT le.room_type::text FROM library_designs_eligible le
                                            JOIN board_items b ON b.studio_design_id = le.design_id
                                           WHERE b.id = x.id LIMIT 1) END AS room,
             CASE WHEN x.available THEN (
               SELECT json_agg(json_build_object('slug', t.slug, 'name', t.name) ORDER BY t.slug)
                 FROM file_colour_families cf JOIN tags t ON t.id = cf.tag_id
                WHERE cf.file_id = (x.file->>'id')::uuid) END AS families,
             (SELECT b.product_id FROM board_items b WHERE b.id = x.id) AS product_id
        FROM (SELECT ${itemColumns()} ${itemJoins(me)} WHERE i.board_id = ${boardId}) x`)) as unknown as (ItemRow & {
      styles: Named[] | null;
      room: string | null;
      families: Named[] | null;
      product_id: string | null;
    })[];
    const products = new Map(
      (
        await this.catalogue.listedCards(rows.flatMap((r) => (r.product_id ? [r.product_id] : [])))
      ).map((c) => [c.id, c]),
    );
    const known = new Map(
      (
        (await this.db.execute(
          sql`SELECT slug, name FROM styles WHERE status = 'active'`,
        )) as unknown as Named[]
      ).map((s) => [s.slug, s.name]),
    );
    const labels = new Map<string, string>();
    for (const [slug, name] of known) labels.set(`styles:${slug}`, name);
    const items = rows.map((r): BoardFacetItem => {
      const product = r.product_id ? products.get(r.product_id) : undefined;
      for (const f of r.families ?? []) labels.set(`colour_families:${f.slug}`, f.name);
      const swatch = r.kind === 'material_swatch' ? r.swatch?.name : undefined;
      const material = swatch ? materialSlug(swatch) : '';
      if (swatch && material) labels.set(`materials:${material}`, swatch.slice(0, 80));
      return {
        item_id: r.id,
        styles: [
          ...(r.styles ?? []).map((s) => s.slug),
          // A catalogue word counts only when it is one of Tatva's own styles.
          ...(product?.styles ?? []).filter((s) => known.has(s)),
        ],
        rooms: r.room ? [r.room] : [],
        colour_families: (r.families ?? []).map((f) => f.slug),
        materials: [...(product?.materials ?? []), ...(material ? [material] : [])],
      };
    });
    return { items, labels };
  }
}
