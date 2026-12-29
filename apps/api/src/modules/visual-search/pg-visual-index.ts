import type { RoomType } from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql, type SQL } from 'drizzle-orm';
import { designNotHidden } from '../ideas/ideas.query';
import type { VisualIndex } from './ports';

/** pgvector literal for a query vector: only finite numbers reach it (checked by `validVector`). */
export const vectorLiteral = (v: readonly number[]): string => `[${v.join(',')}]`;

/** `AND` the room, over `visual_search_eligible` as `v`; nothing when no room is asked. */
export const inRooms = (rooms: readonly RoomType[]): SQL =>
  rooms.length === 0
    ? sql``
    : sql`AND v.room_type::text IN (${sql.join(
        rooms.map((r) => sql`${r}`),
        sql`, `,
      )})`;

/**
 * PT-07: the nearest library designs by cosine distance over `file_embeddings` (migration 0281),
 * joined to the one rights rule `visual_search_eligible` (0481), so a vector whose picture may no
 * longer be used is never returned. `null` while the table does not exist, which is every database
 * without pgvector, so the route answers 503 `index_not_ready` (FR-8).
 */
export class PgVisualIndex implements VisualIndex {
  constructor(private readonly db: DbHandle) {}

  private async exists(): Promise<boolean> {
    const rows = (await this.db.db.execute(
      sql`SELECT to_regclass('public.file_embeddings') IS NOT NULL AS ok`,
    )) as unknown as { ok: boolean }[];
    return rows[0]?.ok === true;
  }

  async count(modelVersion: string, rooms: readonly RoomType[]): Promise<number | null> {
    if (!(await this.exists())) return null;
    const rows = (await this.db.db.execute(sql`
      SELECT count(*)::int AS n
        FROM file_embeddings fe
        JOIN visual_search_eligible v ON v.file_id = fe.file_id
       WHERE fe.model = ${modelVersion} ${inRooms(rooms)}`)) as unknown as { n: number }[];
    return rows[0]?.n ?? 0;
  }

  async nearest(
    vector: readonly number[],
    modelVersion: string,
    limit: number,
    viewerUserId: string,
    rooms: readonly RoomType[],
  ): Promise<{ design_id: string }[] | null> {
    if (!(await this.exists())) return null;
    return (await this.db.db.execute(sql`
      SELECT v.design_id::text AS design_id
        FROM file_embeddings fe
        JOIN visual_search_eligible v ON v.file_id = fe.file_id
       WHERE fe.model = ${modelVersion} ${inRooms(rooms)}
         AND ${designNotHidden(viewerUserId, sql.raw('v.design_id'))}
       ORDER BY fe.embedding <=> ${vectorLiteral(vector)}::vector
       LIMIT ${limit}`)) as unknown as { design_id: string }[];
  }
}
