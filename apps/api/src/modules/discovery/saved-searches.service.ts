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
  project_id: string | null;
  project_name: string | null;
}
const iso = (v: string | Date) => new Date(v).toISOString().replace(/\.\d{3}Z$/, '.000Z');

/**
 * HZ-06: a member's own saved directory searches (up to 10). Private to the member; 404 while
 * `mvx_saved_searches` is off. A stored query that no longer fits today's filter vocabulary is
 * dropped from the list rather than failing it (the vocabulary can only grow, but old rows must
 * never break a read). A search may belong to one of the member's own home projects (FR-7); the
 * project is answered only to a client that asks, since the shape is strict on installed apps.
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

  private shape(r: Row, withProject: boolean): SavedSearch | null {
    const q = SavedSearchQuery.safeParse(r.query);
    if (!q.success) return null;
    return {
      id: r.id,
      name: r.name,
      query: q.data,
      created_at: iso(r.created_at),
      ...(withProject
        ? { home_project: r.project_id ? { id: r.project_id, name: r.project_name! } : null }
        : {}),
    };
  }

  async list(actor: UserActor, withProject = false): Promise<SavedSearchList> {
    await this.gate();
    const rows = (await this.handle.db.execute(sql`
      SELECT s.id, s.name, s.query, s.created_at, hp.id AS project_id, hp.name AS project_name
        FROM saved_directory_searches s
        LEFT JOIN home_projects hp ON hp.id = s.home_project_id
              AND hp.owner_user_id = s.user_id AND hp.deleted_at IS NULL
       WHERE s.user_id = ${actor.userId}
       ORDER BY s.created_at DESC LIMIT ${SAVED_SEARCH_LIMIT}`)) as unknown as Row[];
    return {
      searches: rows
        .map((r) => this.shape(r, withProject))
        .filter((s): s is SavedSearch => s !== null),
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
      let project: { id: string; name: string } | undefined;
      if (body.home_project_id) {
        // Only the member's own: a project shared with them answers as if it did not exist.
        [project] = (await tx.execute(sql`
          SELECT id, name FROM home_projects
           WHERE id = ${body.home_project_id} AND owner_user_id = ${actor.userId}
             AND deleted_at IS NULL`)) as unknown as { id: string; name: string }[];
        if (!project) throw new ApiError('NOT_FOUND');
      }
      const [row] = (await tx.execute(sql`
        INSERT INTO saved_directory_searches (user_id, name, query, home_project_id)
        VALUES (${actor.userId}, ${body.name}, ${JSON.stringify(body.query)}::jsonb,
                ${project?.id ?? null})
        RETURNING id, name, query, created_at`)) as unknown as Row[];
      return this.shape(
        { ...row!, project_id: project?.id ?? null, project_name: project?.name ?? null },
        body.home_project_id !== undefined,
      )!;
    });
  }

  async remove(actor: UserActor, id: string): Promise<void> {
    await this.gate();
    const gone = (await this.handle.db.execute(sql`
      DELETE FROM saved_directory_searches WHERE id = ${id} AND user_id = ${actor.userId} RETURNING id`)) as unknown as unknown[];
    if (gone.length === 0) throw new ApiError('NOT_FOUND');
  }
}
