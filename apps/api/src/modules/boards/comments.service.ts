import { Injectable } from '@nestjs/common';
import {
  BOARD_COMMENTS_PAGE,
  boardRoleAtLeast,
  type BoardComment,
  type BoardComments,
  type BoardCommentsQuery,
  type BoardViewerRole,
  type CreateBoardComment,
} from '@tatva/contracts';
import { screenText } from '@tatva/core';
import { sql, type SQL } from 'drizzle-orm';
import { AuditService } from '../../common/audit/audit.service';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { blockedBetween, type Runner } from '../conversations/conversation-views';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { BoardAccess } from './board-access';

/** As moodboard comments (MB-07): new comments an hour for each person, counted where they are kept. */
const COMMENTS_AN_HOUR = 30;

interface Row {
  id: string;
  item_id: string | null;
  on_item: boolean;
  author_name: string | null;
  mine: boolean;
  body: string;
  created_at: string;
}

/**
 * PT-05 "Can comment": what the people on a board say about it or about one item. Who is on the board is
 * decided by `BoardAccess.accessible` on every call, so taking someone off ends it at once. Two people who
 * blocked each other never read each other's words here, and a member blocked with the owner reads 404.
 * Nothing here is written to the activity list: installed phones read its kinds strictly.
 */
@Injectable()
export class BoardCommentsService {
  constructor(
    private readonly access: BoardAccess,
    private readonly flags: FeatureFlagsService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.access.db.db;
  }

  private async assertOn(): Promise<void> {
    await this.access.assertOn();
    await this.flags.assertOn('mvx_board_collab');
  }

  /** The caller's role on the board, 404 for a stranger and for a member blocked with the owner. */
  private async open(
    runner: Runner,
    me: string,
    boardId: string,
    min: BoardViewerRole,
  ): Promise<BoardViewerRole> {
    // Read first, then the role: a blocked viewer reads the same 404 as any other blocked member.
    const { board, role } = await this.access.accessible(runner, me, boardId, 'viewer', true);
    if (board.owner_user_id !== me && (await blockedBetween(runner, me, board.owner_user_id)))
      throw new ApiError('BOARD_NOT_FOUND');
    if (!boardRoleAtLeast(role, min)) throw new ApiError('FORBIDDEN');
    return role;
  }

  private async rows(runner: Runner, me: string, where: SQL, limit: number): Promise<Row[]> {
    return (await runner.execute(sql`
      SELECT c.id, i.id AS item_id, c.on_item, c.body,
             CASE WHEN c.author_user_id IS NULL THEN NULL
                  ELSE coalesce(nullif(u.name, ''), 'Tatva member') END AS author_name,
             coalesce(c.author_user_id = ${me}, false) AS mine,
             to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at
        FROM board_comments c
        LEFT JOIN users u ON u.id = c.author_user_id
        -- An item moved to another board is not on this one any more.
        LEFT JOIN board_items i ON i.id = c.item_id AND i.board_id = c.board_id
       WHERE c.deleted_at IS NULL AND ${where}
         AND NOT EXISTS (SELECT 1 FROM blocks k
              WHERE (k.blocker_user_id = ${me} AND k.blocked_user_id = c.author_user_id)
                 OR (k.blocker_user_id = c.author_user_id AND k.blocked_user_id = ${me}))
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT ${limit}`)) as unknown as Row[];
  }

  private shape(row: Row, role: BoardViewerRole): BoardComment {
    return {
      id: row.id,
      item_id: row.item_id,
      on_item: row.on_item,
      author_name: row.author_name,
      mine: row.mine,
      can_delete: row.mine || role === 'owner',
      body: row.body,
      created_at: row.created_at,
    };
  }

  /** GET /boards/{id}/comments: the newest first, for everyone on the board. */
  async list(actor: UserActor, boardId: string, query: BoardCommentsQuery): Promise<BoardComments> {
    await this.assertOn();
    const me = actor.userId;
    const role = await this.open(this.db, me, boardId, 'viewer');
    // The place to go on from is a comment on this board, removed or not; any other id finds nothing.
    const before = query.before
      ? sql`AND (c.created_at, c.id) < (SELECT p.created_at, p.id FROM board_comments p
                                         WHERE p.id = ${query.before} AND p.board_id = ${boardId})`
      : sql``;
    const rows = await this.rows(
      this.db,
      me,
      sql`c.board_id = ${boardId} ${before}`,
      BOARD_COMMENTS_PAGE + 1,
    );
    const page = rows.slice(0, BOARD_COMMENTS_PAGE);
    return {
      board_id: boardId,
      can_comment: actor.status === 'active' && boardRoleAtLeast(role, 'commenter'),
      data: page.map((r) => this.shape(r, role)),
      next_before: rows.length > BOARD_COMMENTS_PAGE ? page.at(-1)!.id : null,
    };
  }

  /** POST /boards/{id}/comments: the owner, an editor or a commenter; a viewer reads 403. */
  async add(actor: UserActor, boardId: string, body: CreateBoardComment): Promise<BoardComment> {
    await this.assertOn();
    const me = actor.userId;
    return this.db.transaction(async (tx) => {
      const role = await this.open(tx, me, boardId, 'commenter');
      if (screenText(body.body) !== null) throw new ApiError('BLOCKED_TEXT');
      if (body.item_id) {
        const [item] = (await tx.execute(sql`
          SELECT 1 FROM board_items WHERE id = ${body.item_id} AND board_id = ${boardId}`)) as unknown as object[];
        if (!item) throw new ApiError('NOT_FOUND');
      }
      const [n] = (await tx.execute(sql`
        SELECT count(*)::int AS n FROM board_comments
         WHERE author_user_id = ${me} AND created_at > now() - interval '1 hour'`)) as unknown as {
        n: number;
      }[];
      if (n!.n >= COMMENTS_AN_HOUR) throw new ApiError('RATE_LIMITED', { retry_after_s: 600 });
      const [c] = (await tx.execute(sql`
        INSERT INTO board_comments (board_id, item_id, on_item, author_user_id, body)
        VALUES (${boardId}, ${body.item_id ?? null}, ${body.item_id !== undefined}, ${me}, ${body.body})
        RETURNING id`)) as unknown as { id: string }[];
      const [row] = await this.rows(tx, me, sql`c.id = ${c!.id}`, 1);
      return this.shape(row!, role);
    });
  }

  /**
   * DELETE /boards/{id}/comments/{commentId}: the person who wrote it, or the owner (audited). Anyone
   * else reads 404. Taking back one's own words stays open to a member who was moved to viewer or
   * blocked since; only being off the board ends it.
   */
  async remove(actor: UserActor, boardId: string, commentId: string): Promise<void> {
    await this.assertOn();
    const me = actor.userId;
    await this.db.transaction(async (tx) => {
      const { role } = await this.access.accessible(tx, me, boardId, 'viewer', true);
      const [c] = (await tx.execute(sql`
        SELECT author_user_id FROM board_comments
         WHERE id = ${commentId} AND board_id = ${boardId} AND deleted_at IS NULL
         FOR UPDATE`)) as unknown as { author_user_id: string | null }[];
      const own = c?.author_user_id === me;
      if (!c || (!own && role !== 'owner')) throw new ApiError('NOT_FOUND');
      await tx.execute(
        sql`UPDATE board_comments SET body = NULL, deleted_at = now() WHERE id = ${commentId}`,
      );
      if (!own) {
        await this.audit.write(tx, {
          actor: { actorType: 'user', actorId: me },
          action: 'board.comment_removed',
          entityType: 'board',
          entityId: boardId,
          after: { comment_id: commentId },
        });
      }
    });
  }
}
