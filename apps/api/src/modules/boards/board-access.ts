import { Inject, Injectable } from '@nestjs/common';
import { boardRoleAtLeast, type BoardsLimitsSetting, type BoardViewerRole } from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { Runner } from '../conversations/conversation-views';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { BOARD_COLUMNS, type BoardRow } from './views';

/**
 * The two checks every board route makes (prompt 04 sections 7 and 10): the `features.boards`
 * switch (off answers 404 so nothing is discoverable) and ownership in the query itself (another
 * member's board is 404, never 403; there is no row-level security, MVP-D-104).
 */
@Injectable()
export class BoardAccess {
  constructor(
    @Inject(DB) readonly db: DbHandle,
    private readonly settings: SettingsService,
    private readonly flags: FeatureFlagsService,
  ) {}

  async assertOn(): Promise<void> {
    const flag = await this.settings.get(SETTING.boardsFeatures.key, SETTING.boardsFeatures.schema);
    if (!flag.enabled) throw new ApiError('NOT_FOUND');
  }

  limits(): Promise<BoardsLimitsSetting> {
    return this.settings.get(SETTING.boardsLimits.key, SETTING.boardsLimits.schema);
  }

  /** The caller's live board, optionally locked; 404 BOARD_NOT_FOUND for anything else. */
  async owned(runner: Runner, me: string, boardId: string, lock = false): Promise<BoardRow> {
    const rows = (await runner.execute(sql`
      SELECT ${BOARD_COLUMNS} FROM boards b
       WHERE b.id = ${boardId} AND b.owner_user_id = ${me} AND b.deleted_at IS NULL
       ${lock ? sql`FOR UPDATE OF b` : sql``}`)) as unknown as BoardRow[];
    const row = rows[0];
    if (!row) throw new ApiError('BOARD_NOT_FOUND');
    return row;
  }

  /**
   * PT-05: the board and the caller's role on it, for a route that needs at least `min`. The owner
   * always passes; an active collaborator passes at or above `min` (403 FORBIDDEN below it); anyone
   * else, an unanswered invitation included, reads 404 BOARD_NOT_FOUND (never 403). Collaborators
   * count only while `collab` is true (the `mvx_board_collab` switch), so off is owner-only again.
   */
  async accessible(
    runner: Runner,
    me: string,
    boardId: string,
    min: BoardViewerRole,
    collab: boolean,
    lock = false,
  ): Promise<{ board: BoardRow; role: BoardViewerRole }> {
    const rows = (await runner.execute(sql`
      SELECT ${BOARD_COLUMNS},
             CASE WHEN b.owner_user_id = ${me} THEN 'owner' ELSE m.role::text END AS viewer_role
        FROM boards b
        LEFT JOIN board_members m
          ON m.board_id = b.id AND m.user_id = ${me} AND m.status = 'active' AND ${collab}
       WHERE b.id = ${boardId} AND b.deleted_at IS NULL
         AND (b.owner_user_id = ${me} OR m.user_id IS NOT NULL)
       ${lock ? sql`FOR UPDATE OF b` : sql``}`)) as unknown as (BoardRow & {
      viewer_role: BoardViewerRole;
    })[];
    const row = rows[0];
    if (!row) throw new ApiError('BOARD_NOT_FOUND');
    if (!boardRoleAtLeast(row.viewer_role, min)) throw new ApiError('FORBIDDEN');
    const { viewer_role: role, ...board } = row;
    return { board, role };
  }

  /**
   * PT-05 part 2: the access check of a route a collaborator may use (items, sections). With
   * `mvx_board_collab` off it is exactly `owned()` (the owner, else 404), so off is the old path;
   * on, it is `accessible()` at `min`.
   */
  async member(
    runner: Runner,
    me: string,
    boardId: string,
    min: BoardViewerRole,
    lock = false,
  ): Promise<{ board: BoardRow; role: BoardViewerRole }> {
    if (!(await this.flags.isOn('mvx_board_collab'))) {
      return { board: await this.owned(runner, me, boardId, lock), role: 'owner' };
    }
    return this.accessible(runner, me, boardId, min, true, lock);
  }

  /** PT-05 FR-8: a collaborator added items; the line names them when read, never copies a name. */
  async logItemsAdded(runner: Runner, boardId: string, actor: string, count: number) {
    await runner.execute(sql`
      INSERT INTO board_activity (board_id, actor_user_id, kind, detail)
      VALUES (${boardId}, ${actor}, 'items_added', ${JSON.stringify({ count })}::jsonb)`);
  }

  /** Marks the board as just edited (B-01 orders by it; the save suggestion reads it). */
  async touch(runner: Runner, boardId: string): Promise<void> {
    await runner.execute(
      sql`UPDATE boards SET last_edited_at = clock_timestamp() WHERE id = ${boardId}`,
    );
  }
}
