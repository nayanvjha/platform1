import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { VisualIndex } from './ports';

/** pgvector literal for a query vector: only finite numbers reach it (checked by `validVector`). */
export const vectorLiteral = (v: readonly number[]): string => `[${v.join(',')}]`;

/**
 * PT-07: the nearest published photos by cosine distance over `file_embeddings` (migration 0281).
 * `null` while the table does not exist, which is every database without pgvector, so the route
 * answers 503 `index_not_ready` (FR-8). The service re-checks every id against the eligible ideas,
 * blocks and hides afterwards, so this query can only ever shorten the answer.
 */
export class PgVisualIndex implements VisualIndex {
  constructor(private readonly db: DbHandle) {}

  async ready(): Promise<boolean> {
    const rows = (await this.db.db.execute(
      sql`SELECT to_regclass('public.file_embeddings') IS NOT NULL AS ok`,
    )) as unknown as { ok: boolean }[];
    return rows[0]?.ok === true;
  }

  async nearest(
    vector: readonly number[],
    modelVersion: string,
    limit: number,
  ): Promise<{ portfolio_image_id: string }[] | null> {
    if (!(await this.ready())) return null;
    const rows = (await this.db.db.execute(sql`
      SELECT pi.id::text AS portfolio_image_id
        FROM file_embeddings fe
        JOIN portfolio_images pi ON pi.file_id = fe.file_id
       WHERE fe.model = ${modelVersion}
       ORDER BY fe.embedding <=> ${vectorLiteral(vector)}::vector
       LIMIT ${limit}`)) as unknown as { portfolio_image_id: string }[];
    return rows;
  }
}
