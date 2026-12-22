import { Inject, Injectable } from '@nestjs/common';
import {
  SAVED_SEARCH_LIMIT,
  SavedSearchQuery,
  type SavedSearch,
  type SavedSearchCreate,
  type SavedSearchList,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';

interface Row {
  id: string;
  name: string;
  query: unknown;
  created_at: string | Date;
}
const iso = (v: string | Date) => new Date(v).toISOString().replace(/\.\d{3}Z$/, '.000Z');

/**
 * HZ-06: a member's own saved directory searches (up to 10). Private to the member; 404 while
 * `mvx_saved_searches` is off. A stored query that no longer fits today's filter vocabulary is
 * dropped from the list rather than failing it (the vocabulary can only grow, but old rows must
 * never break a read).
 */
@Injectable()
export class SavedSearchesService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
  ) {}

  private async gate(): Promise<void> {
    if (!(await this.flags.isOn('mvx_saved_searches'))) throw new ApiError('NOT_FOUND');
  }

  private shape(r: Row): SavedSearch | null {
    const q = SavedSearchQuery.safeParse(r.query);
    return q.success
      ? { id: r.id, name: r.name, query: q.data, created_at: iso(r.created_at) }
      : null;
  }

  async list(actor: UserActor): Promise<SavedSearchList> {
    await this.gate();
    const rows = (await this.handle.db.execute(sql`
      SELECT id, name, query, created_at FROM saved_directory_searches
       WHERE user_id = ${actor.userId} ORDER BY created_at DESC LIMIT ${SAVED_SEARCH_LIMIT}`)) as unknown as Row[];
    return {
      searches: rows.map((r) => this.shape(r)).filter((s): s is SavedSearch => s !== null),
      limit: SAVED_SEARCH_LIMIT,
    };
  }

  async create(actor: UserActor, body: SavedSearchCreate): Promise<SavedSearch> {
    await this.gate();
    return this.handle.db.transaction(async (tx) => {
      // One lock per member makes the limit hold under two simultaneous saves.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`saved-search:${actor.userId}`}, 0))`,
      );
      const [saved] = (await tx.execute(
        sql`SELECT count(*)::int AS n FROM saved_directory_searches WHERE user_id = ${actor.userId}`,
      )) as unknown as { n: number }[];
      if ((saved?.n ?? 0) >= SAVED_SEARCH_LIMIT)
        throw new ApiError('LIMIT_REACHED', { limit: SAVED_SEARCH_LIMIT });
      const [row] = (await tx.execute(sql`
        INSERT INTO saved_directory_searches (user_id, name, query)
        VALUES (${actor.userId}, ${body.name}, ${JSON.stringify(body.query)}::jsonb)
        RETURNING id, name, query, created_at`)) as unknown as Row[];
      return this.shape(row!)!;
    });
  }

  async remove(actor: UserActor, id: string): Promise<void> {
    await this.gate();
    const gone = (await this.handle.db.execute(sql`
      DELETE FROM saved_directory_searches WHERE id = ${id} AND user_id = ${actor.userId} RETURNING id`)) as unknown as unknown[];
    if (gone.length === 0) throw new ApiError('NOT_FOUND');
  }
}
