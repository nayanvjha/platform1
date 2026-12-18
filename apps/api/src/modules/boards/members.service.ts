import { Injectable } from '@nestjs/common';
import {
  BOARD_MEMBERS_MAX,
  type BoardActivity,
  type BoardDetail,
  type BoardInvitations,
  type BoardMemberRole,
  type BoardMembers,
  type InvitationSent,
  type InviteBoardMember,
  type PatchBoardMember,
  type SharedWithMe,
} from '@tatva/contracts';
import { normalisePhone } from '@tatva/core';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { blockedBetween, type Runner } from '../conversations/conversation-views';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { BoardAccess } from './board-access';
import { BoardsService } from './boards.service';

const ACTIVITY_SHOWN = 50;
const SENT: InvitationSent = { status: 'sent' };

/**
 * PT-05 collaborative boards: members, roles, invitations and the activity list. Owner-only routes
 * use `owned()` (a collaborator, like a stranger, reads 404 there); member routes use
 * `accessible()`. Everything answers 404 while `mvx_board_collab` is off.
 */
@Injectable()
export class BoardMembersService {
  constructor(
    private readonly access: BoardAccess,
    private readonly flags: FeatureFlagsService,
    private readonly boards: BoardsService,
  ) {}

  private get db() {
    return this.access.db.db;
  }

  private async assertOn(): Promise<void> {
    await this.access.assertOn();
    await this.flags.assertOn('mvx_board_collab');
  }

  private async log(
    runner: Runner,
    boardId: string,
    actor: string,
    kind: string,
    detail: Record<string, unknown> = {},
  ): Promise<void> {
    await runner.execute(sql`
      INSERT INTO board_activity (board_id, actor_user_id, kind, detail)
      VALUES (${boardId}, ${actor}, ${kind}, ${JSON.stringify(detail)}::jsonb)`);
  }

  /** GET /boards/{id}/members: any member, the owner first. */
  async list(actor: UserActor, boardId: string): Promise<BoardMembers> {
    await this.assertOn();
    const { board, role } = await this.access.accessible(
      this.db,
      actor.userId,
      boardId,
      'viewer',
      true,
    );
    const rows = (await this.db.execute(sql`
      SELECT u.id AS user_id, coalesce(nullif(u.name, ''), 'Tatva member') AS name,
             'owner' AS role, 'active' AS status, false AS is_professional, 0 AS ord,
             to_timestamp(0) AS at
        FROM users u WHERE u.id = ${board.owner_user_id}
      UNION ALL
      SELECT u.id, coalesce(nullif(u.name, ''), 'Tatva member'), m.role::text, m.status::text,
             m.is_professional, 1, m.created_at
        FROM board_members m JOIN users u ON u.id = m.user_id
       WHERE m.board_id = ${boardId}
         ${role === 'owner' ? sql`` : sql`AND m.status = 'active'`}
       ORDER BY ord, at, user_id`)) as unknown as BoardMembers['members'];
    return {
      board_id: boardId,
      viewer_role: role,
      members: rows.map((r) => ({
        user_id: r.user_id,
        name: r.name,
        role: r.role,
        status: r.status,
        is_professional: r.is_professional,
      })),
    };
  }

  /**
   * POST /boards/{id}/members (owner only). A phone number that has no account, or names the owner,
   * or a member blocked either way, still answers "sent" and stores nothing, so the answer never
   * says whether a number has an account (section 11). A professional is added by their id.
   */
  async invite(
    actor: UserActor,
    boardId: string,
    body: InviteBoardMember,
  ): Promise<InvitationSent> {
    await this.assertOn();
    const me = actor.userId;
    return this.db.transaction(async (tx) => {
      await this.access.owned(tx, me, boardId, true);
      let target: string | null = null;
      let professional = false;
      if ('phone' in body) {
        const phone = normalisePhone(body.phone);
        if (!phone) {
          throw new ApiError('VALIDATION_FAILED', {
            fields: [{ path: 'phone', rule: 'phone_invalid' }],
          });
        }
        const [u] = (await tx.execute(sql`
          SELECT id FROM users WHERE phone = ${phone} AND status = 'active' LIMIT 1`)) as unknown as {
          id: string;
        }[];
        target = u?.id ?? null;
      } else {
        const [p] = (await tx.execute(sql`
          SELECT user_id FROM professionals WHERE id = ${body.professional_id}`)) as unknown as {
          user_id: string;
        }[];
        // A professional is picked from a conversation or a profile, so an unknown id is an error.
        if (!p) throw new ApiError('NOT_FOUND');
        target = p.user_id;
        professional = true;
      }
      if (!target || target === me || (await blockedBetween(tx, me, target))) return SENT;
      await this.checkRoom(tx, boardId, target);
      const inserted = (await tx.execute(sql`
        INSERT INTO board_members (board_id, user_id, role, invited_by, is_professional)
        VALUES (${boardId}, ${target}, ${body.role}, ${me}, ${professional})
        ON CONFLICT (board_id, user_id) DO NOTHING
        RETURNING user_id`)) as unknown as unknown[];
      if (inserted.length > 0) {
        await this.log(tx, boardId, me, 'member_invited', { user_id: target, role: body.role });
      }
      return SENT;
    });
  }

  /** At most BOARD_MEMBERS_MAX people including the owner; a repeat invitation is not counted. */
  private async checkRoom(tx: Tx, boardId: string, target: string): Promise<void> {
    const [row] = (await tx.execute(sql`
      SELECT count(*)::int AS n,
             bool_or(user_id = ${target}) AS already
        FROM board_members WHERE board_id = ${boardId}`)) as unknown as {
      n: number;
      already: boolean | null;
    }[];
    if (row?.already) return;
    if ((row?.n ?? 0) + 1 >= BOARD_MEMBERS_MAX) {
      throw new ApiError('LIMIT_REACHED', { limit: BOARD_MEMBERS_MAX });
    }
  }

  /** PATCH /boards/{id}/members/{userId} (owner only): effective on the member's next request. */
  async changeRole(
    actor: UserActor,
    boardId: string,
    userId: string,
    body: PatchBoardMember,
  ): Promise<BoardMembers> {
    await this.assertOn();
    await this.db.transaction(async (tx) => {
      await this.access.owned(tx, actor.userId, boardId, true);
      const [m] = (await tx.execute(sql`
        SELECT is_professional FROM board_members
         WHERE board_id = ${boardId} AND user_id = ${userId}`)) as unknown as {
        is_professional: boolean;
      }[];
      if (!m) throw new ApiError('NOT_FOUND');
      if (m.is_professional && body.role === 'viewer') {
        throw new ApiError('VALIDATION_FAILED', { field: 'role', rule: 'professional_role' });
      }
      await tx.execute(sql`
        UPDATE board_members SET role = ${body.role}
         WHERE board_id = ${boardId} AND user_id = ${userId}`);
      await this.log(tx, boardId, actor.userId, 'member_role_changed', {
        user_id: userId,
        role: body.role,
      });
    });
    return this.list(actor, boardId);
  }

  /**
   * DELETE /boards/{id}/members/{userId}: the owner removes anyone, or a member leaves (their own
   * id). Effective on their next request. Items they added stay on the board.
   */
  async remove(actor: UserActor, boardId: string, userId: string): Promise<void> {
    await this.assertOn();
    const me = actor.userId;
    await this.db.transaction(async (tx) => {
      const leaving = userId === me;
      if (leaving) await this.access.accessible(tx, me, boardId, 'viewer', true);
      else await this.access.owned(tx, me, boardId, true);
      const gone = (await tx.execute(sql`
        DELETE FROM board_members WHERE board_id = ${boardId} AND user_id = ${userId}
        RETURNING user_id`)) as unknown as unknown[];
      if (gone.length === 0) throw new ApiError('NOT_FOUND');
      await this.log(tx, boardId, me, leaving ? 'member_left' : 'member_removed', {
        user_id: userId,
      });
    });
  }

  /** POST /boards/invitations/{boardId}/accept: the invited member joins. */
  async accept(actor: UserActor, boardId: string): Promise<BoardMembers> {
    await this.assertOn();
    await this.db.transaction(async (tx) => {
      const done = (await tx.execute(sql`
        UPDATE board_members m SET status = 'active', accepted_at = now()
          FROM boards b
         WHERE m.board_id = ${boardId} AND m.user_id = ${actor.userId} AND m.status = 'invited'
           AND b.id = m.board_id AND b.deleted_at IS NULL
        RETURNING m.user_id`)) as unknown as unknown[];
      if (done.length === 0) throw new ApiError('BOARD_NOT_FOUND');
      await this.log(tx, boardId, actor.userId, 'member_joined');
    });
    return this.list(actor, boardId);
  }

  /** GET /boards/invitations: the caller's unanswered invitations to live boards. */
  async invitations(actor: UserActor): Promise<BoardInvitations> {
    await this.assertOn();
    const rows = (await this.db.execute(sql`
      SELECT b.id AS board_id, b.name AS board_name,
             coalesce(nullif(o.name, ''), 'Tatva member') AS owner_name, m.role::text AS role,
             to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS invited_at
        FROM board_members m
        JOIN boards b ON b.id = m.board_id AND b.deleted_at IS NULL
        JOIN users o ON o.id = b.owner_user_id
       WHERE m.user_id = ${actor.userId} AND m.status = 'invited'
       ORDER BY m.created_at DESC, b.id`)) as unknown as BoardInvitations['data'];
    return { data: rows };
  }

  /** GET /boards/shared-with-me: boards where the caller is an active collaborator. */
  async sharedWithMe(actor: UserActor): Promise<SharedWithMe> {
    await this.assertOn();
    const rows = (await this.db.execute(sql`
      SELECT b.id AS board_id, b.name, coalesce(nullif(o.name, ''), 'Tatva member') AS owner_name,
             m.role::text AS role,
             (SELECT count(*)::int FROM board_items i WHERE i.board_id = b.id) AS item_count
        FROM board_members m
        JOIN boards b ON b.id = m.board_id AND b.deleted_at IS NULL
        JOIN users o ON o.id = b.owner_user_id
       WHERE m.user_id = ${actor.userId} AND m.status = 'active'
       ORDER BY b.last_edited_at DESC, b.id`)) as unknown as SharedWithMe['data'];
    return { data: rows };
  }

  /** GET /boards/{id}/as-member: the board as a collaborator sees it (the owner may read it too). */
  async view(actor: UserActor, boardId: string): Promise<BoardDetail> {
    await this.assertOn();
    const { board } = await this.access.accessible(this.db, actor.userId, boardId, 'viewer', true);
    return this.boards.detail(this.db, actor.userId, board);
  }

  /** GET /boards/{id}/activity: the newest lines, names as members see them. */
  async activity(actor: UserActor, boardId: string): Promise<BoardActivity> {
    await this.assertOn();
    await this.access.accessible(this.db, actor.userId, boardId, 'viewer', true);
    const rows = (await this.db.execute(sql`
      SELECT a.id, a.kind,
             coalesce(nullif(u.name, ''), CASE WHEN u.id IS NULL THEN NULL ELSE 'Tatva member' END)
               AS actor_name,
             CASE WHEN s.id IS NULL THEN NULL ELSE coalesce(nullif(s.name, ''), 'Tatva member') END
               AS subject_name,
             a.detail->>'role' AS role,
             (a.detail->>'count')::int AS count,
             to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at
        FROM board_activity a
        LEFT JOIN users u ON u.id = a.actor_user_id
        LEFT JOIN users s ON s.id = (a.detail->>'user_id')::uuid
       WHERE a.board_id = ${boardId}
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT ${ACTIVITY_SHOWN}`)) as unknown as BoardActivity['data'];
    return {
      board_id: boardId,
      data: rows.map((r) => ({ ...r, role: (r.role as BoardMemberRole | null) ?? null })),
    };
  }
}
