import { Injectable } from '@nestjs/common';
import {
  BOARD_LIKED_ASPECTS,
  BOARDS_SEARCH_ITEMS,
  BOARDS_SEARCH_MAX,
  type BoardItemKind,
  type BoardLikedAspect,
  type BoardMatch,
  type BoardsSearchBody,
  type BoardsSearchResult,
} from '@tatva/contracts';
import { sql, type SQL } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { escapeLike } from '../../common/database/like';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { BoardAccess, NOT_BLOCKED } from './board-access';

/** What each liked thing is called on the save sheet, and the other way people write it. */
const LIKED: Record<BoardLikedAspect, { label: string; also?: string }> = {
  colour: { label: 'Colour', also: 'color' },
  layout: { label: 'Layout' },
  material: { label: 'Material' },
  furniture: { label: 'Furniture' },
  mood: { label: 'Mood' },
  lighting: { label: 'Lighting' },
  storage: { label: 'Storage' },
  whole_look: { label: 'Whole look' },
};
/** The liked aspects these words name ("light" finds Lighting). */
export function likedAspectsOf(q: string): BoardLikedAspect[] {
  const words = q.trim().toLowerCase();
  if (words === '') return [];
  return BOARD_LIKED_ASPECTS.filter((a) =>
    [LIKED[a].label.toLowerCase(), LIKED[a].also ?? ''].some(
      (name) => name.startsWith(words) || name.includes(` ${words}`) || `${name}s` === words,
    ),
  );
}

/** A text array parameter; `sql` would otherwise spread the list into separate values. */
export const textArray = (values: readonly string[]): SQL =>
  sql`ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(values)}::jsonb))::text[]`;

const EXCERPT = 160;
/** The part of a long note around the words, on one line. */
export function excerpt(text: string, q: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (line.length <= EXCERPT) return line;
  const at = Math.max(0, line.toLowerCase().indexOf(q.trim().toLowerCase()));
  const from = at + q.length <= EXCERPT - 20 ? 0 : Math.max(0, at - 40);
  const cut = line.slice(from, from + EXCERPT).trim();
  return `${from > 0 ? '...' : ''}${cut}${from + EXCERPT < line.length ? '...' : ''}`;
}

interface HitRow {
  board_id: string;
  board_name: string;
  shared: boolean;
  name_matched: boolean;
  total_items: number | string;
  item_id: string | null;
  kind: BoardItemKind | null;
  matched: BoardMatch | null;
  text: string | null;
  liked: string[] | null;
}

/**
 * PT-06 FR-8: one search over every board the member may open, by note, title, section and what was
 * liked. It answers only what those boards already show that person: on someone else's board the
 * owner's private "why I saved this", likes, products and library designs stay out, as they do in
 * `GET /boards/{id}/as-member`. A few boards per member, so a plain search needs no index. The words
 * are never logged (MVP-D-077).
 */
@Injectable()
export class BoardsSearchService {
  constructor(
    private readonly access: BoardAccess,
    private readonly flags: FeatureFlagsService,
  ) {}

  async search(actor: UserActor, body: BoardsSearchBody): Promise<BoardsSearchResult> {
    await this.access.assertOn();
    await this.flags.assertOn('mvx_search_v2');
    const [collab, sections] = await Promise.all([
      this.flags.isOn('mvx_board_collab'),
      this.flags.isOn('smc_board_sections'),
    ]);
    const me = actor.userId;
    const like = `%${escapeLike(body.q)}%`;
    const aspects = textArray(likedAspectsOf(body.q));
    const rows = (await this.access.db.db.execute(sql`
      WITH mine AS (
        SELECT b.id, b.name, b.last_edited_at, b.owner_user_id = ${me} AS own
          FROM boards b
          LEFT JOIN board_members m
            ON m.board_id = b.id AND m.user_id = ${me} AND m.status = 'active' AND ${collab}
               AND ${NOT_BLOCKED}
         WHERE b.deleted_at IS NULL AND (b.owner_user_id = ${me} OR m.user_id IS NOT NULL)
      ), said AS (
        SELECT i.id, i.board_id, i.kind::text AS kind, i.sort_order, i.created_at,
               CASE WHEN i.note_text ILIKE ${like} THEN i.note_text
                    WHEN i.label_text ILIKE ${like} THEN i.label_text
                    WHEN mine.own AND i.item_note ILIKE ${like} THEN i.item_note END AS note,
               CASE WHEN i.snapshot->>'title' ILIKE ${like} THEN i.snapshot->>'title'
                    WHEN i.snapshot->>'professional_name' ILIKE ${like}
                      THEN i.snapshot->>'professional_name'
                    WHEN i.swatch->>'name' ILIKE ${like} THEN i.swatch->>'name'
                    WHEN p.name ILIKE ${like} THEN p.name END AS title,
               CASE WHEN ${sections} AND s.name ILIKE ${like} THEN s.name END AS section,
               CASE WHEN mine.own AND i.liked_aspects && ${aspects} THEN i.liked_aspects END AS liked
          FROM mine
          JOIN board_items i ON i.board_id = mine.id
          LEFT JOIN board_sections s ON s.id = i.section_id
          LEFT JOIN catalogue_products p ON p.id = i.product_id
         WHERE mine.own OR i.kind::text NOT IN ('library_design', 'product')
      ), hits AS (
        SELECT said.*,
               CASE WHEN note IS NOT NULL THEN 'note' WHEN title IS NOT NULL THEN 'title'
                    WHEN section IS NOT NULL THEN 'section' ELSE 'liked' END AS matched,
               count(*) OVER (PARTITION BY board_id) AS total_items,
               row_number() OVER (
                 PARTITION BY board_id
                 ORDER BY (note IS NULL)::int, (title IS NULL)::int, (section IS NULL)::int,
                          sort_order, created_at, id) AS place
          FROM said
         WHERE coalesce(note, title, section) IS NOT NULL OR liked IS NOT NULL
      ), found AS (
        SELECT mine.*, mine.name ILIKE ${like} AS name_matched
          FROM mine
         WHERE mine.name ILIKE ${like} OR EXISTS (SELECT 1 FROM hits WHERE hits.board_id = mine.id)
         ORDER BY mine.last_edited_at DESC, mine.id DESC
         LIMIT ${BOARDS_SEARCH_MAX}
      )
      SELECT f.id AS board_id, f.name AS board_name, NOT f.own AS shared, f.name_matched,
             coalesce(h.total_items, 0)::int AS total_items, h.id AS item_id, h.kind, h.matched,
             CASE h.matched WHEN 'note' THEN h.note WHEN 'title' THEN h.title
                            WHEN 'section' THEN h.section END AS text,
             h.liked
        FROM found f
        LEFT JOIN hits h ON h.board_id = f.id AND h.place <= ${BOARDS_SEARCH_ITEMS}
       ORDER BY f.last_edited_at DESC, f.id DESC, h.place`)) as unknown as HitRow[];

    const wanted = new Set<string>(likedAspectsOf(body.q));
    const boards = new Map<string, BoardsSearchResult['data'][number]>();
    for (const r of rows) {
      const board = boards.get(r.board_id) ?? {
        board_id: r.board_id,
        board_name: r.board_name,
        shared: r.shared,
        name_matched: r.name_matched,
        total_items: Number(r.total_items),
        items: [],
      };
      boards.set(r.board_id, board);
      if (!r.item_id || !r.kind || !r.matched) continue;
      const text =
        r.matched === 'liked'
          ? (r.liked ?? [])
              .filter((a) => wanted.has(a))
              .map((a) => LIKED[a as BoardLikedAspect].label)
              .join(', ')
          : excerpt(r.text ?? '', body.q);
      board.items.push({ item_id: r.item_id, kind: r.kind, matched: r.matched, text });
    }
    return { data: [...boards.values()] };
  }
}
