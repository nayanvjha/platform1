import { Inject, Injectable } from '@nestjs/common';
import { boardRoleAtLeast, type BoardsLimitsSetting, type BoardViewerRole } from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { Runner } from '../conversations/conversation-views';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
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
  ): Promise<{ board: BoardRow; role: BoardViewerRole }> {
    const rows = (await runner.execute(sql`
      SELECT ${BOARD_COLUMNS},
             CASE WHEN b.owner_user_id = ${me} THEN 'owner' ELSE m.role::text END AS viewer_role
        FROM boards b
        LEFT JOIN board_members m
          ON m.board_id = b.id AND m.user_id = ${me} AND m.status = 'active' AND ${collab}
       WHERE b.id = ${boardId} AND b.deleted_at IS NULL
         AND (b.owner_user_id = ${me} OR m.user_id IS NOT NULL)`)) as unknown as (BoardRow & {
      viewer_role: BoardViewerRole;
    })[];
    const row = rows[0];
    if (!row) throw new ApiError('BOARD_NOT_FOUND');
    if (!boardRoleAtLeast(row.viewer_role, min)) throw new ApiError('FORBIDDEN');
    const { viewer_role: role, ...board } = row;
    return { board, role };
  }

  /**
   * PT-05: a collaborator's write, under the board's lock. Collaborators count here only because
   * the member routes check `mvx_board_collab` first; the owner passes too.
   */
  async lockedAsMember(
    runner: Runner,
    me: string,
    boardId: string,
    min: BoardViewerRole,
  ): Promise<BoardRow> {
    const { board } = await this.accessible(runner, me, boardId, min, true);
    await runner.execute(sql`SELECT 1 FROM boards WHERE id = ${boardId} FOR UPDATE`);
    return board;
  }

  /** Marks the board as just edited (B-01 orders by it; the save suggestion reads it). */
  async touch(runner: Runner, boardId: string): Promise<void> {
    await runner.execute(
      sql`UPDATE boards SET last_edited_at = clock_timestamp() WHERE id = ${boardId}`,
    );
  }
}
