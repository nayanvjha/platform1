import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  BOARD_MEMBERS_MAX,
  CLIENT_FEATURE,
  type AddBoardItem,
  type AddBoardItemResult,
  type BoardAddedBy,
  BOARD_INVITE_LINK_DAYS,
  type BoardInviteLink,
  type BoardPrivacy,
  type BoardPrivacyState,
  type JoinedBoard,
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
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { clientHasFeature } from '../../common/request-context';
import { OtpService } from '../auth/otp.service';
import { blockedBetween, type Runner } from '../conversations/conversation-views';
import { NTF } from '../notifications/catalogue';
import { NotificationService } from '../notifications/notification.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { joinAdds, type ActivityRow } from './activity-lines';
import { BoardAccess, NOT_BLOCKED } from './board-access';
import { BoardsService } from './boards.service';

const ACTIVITY_SHOWN = 50;
/** Rows read to make those lines: adds made together are joined into one. */
const ACTIVITY_READ = 400;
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
    private readonly notifications: NotificationService,
    private readonly otp: OtpService,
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
      -- Someone asked by number shows that number's last four digits, and is named once they join; a professional was picked by name.
      SELECT u.id, CASE WHEN m.status = 'invited' AND NOT m.is_professional THEN 'Invited person'
                        ELSE coalesce(nullif(u.name, ''), 'Tatva member') END, m.role::text, m.status::text,
             m.is_professional, 1, m.created_at
        FROM board_members m JOIN users u ON u.id = m.user_id
       WHERE m.board_id = ${boardId}
         ${role === 'owner' ? sql`` : sql`AND m.status = 'active'`}
      UNION ALL
      SELECT n.id, coalesce('Number ending ' || n.invited_phone_last4, 'Invited person'), n.role::text, 'invited', false, 1, n.created_at
        FROM board_number_invites n
       WHERE n.board_id = ${boardId} AND ${role === 'owner'}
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

  /** The hash invitations to the caller's own number wait under; null without a number. */
  private async myHash(runner: Runner, me: string): Promise<string | null> {
    const [u] = (await runner.execute(sql`
      SELECT phone FROM users WHERE id = ${me} AND deleted_at IS NULL`)) as unknown as {
      phone: string | null;
    }[];
    return u?.phone ? this.otp.phoneHash(u.phone) : null;
  }

  /**
   * POST /boards/{id}/members (owner only). An invitation to a phone number waits under the number's
   * hash until that number answers, so the answer, the list, the limit and "Recent" are the same
   * for every number (section 11). A professional is added by their id.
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
      if ('phone' in body) await this.inviteNumber(tx, me, boardId, body.phone, body.role);
      else await this.inviteProfessional(tx, me, boardId, body.professional_id, body.role);
      return SENT;
    });
  }

  private async inviteNumber(
    tx: Tx,
    me: string,
    boardId: string,
    raw: string,
    role: BoardMemberRole,
  ): Promise<void> {
    const phone = this.otp.normalise(raw);
    const hash = this.otp.phoneHash(phone);
    if (hash === (await this.myHash(tx, me))) return;
    const [u] = (await tx.execute(sql`
      SELECT u.id, EXISTS (SELECT 1 FROM board_members m
                            WHERE m.board_id = ${boardId} AND m.user_id = u.id) AS here
        FROM users u WHERE u.phone = ${phone} AND u.status = 'active' LIMIT 1`)) as unknown as {
      id: string;
      here: boolean;
    }[];
    if (u?.here) return;
    await this.checkRoom(tx, boardId, { hash });
    const [made] = (await tx.execute(sql`
      INSERT INTO board_number_invites (board_id, phone_hash, invited_phone_last4, role, invited_by)
      VALUES (${boardId}, ${hash}, ${phone.slice(-4)}, ${role}, ${me})
      ON CONFLICT (board_id, phone_hash) DO NOTHING RETURNING id`)) as unknown as { id: string }[];
    if (!made) return;
    await this.log(tx, boardId, me, 'member_invited', { invite_id: made.id, role });
    if (u && !(await blockedBetween(tx, me, u.id)))
      await this.notify(tx, me, u.id, boardId, made.id);
  }

  private async inviteProfessional(
    tx: Tx,
    me: string,
    boardId: string,
    professionalId: string,
    role: BoardMemberRole,
  ): Promise<void> {
    const [p] = (await tx.execute(sql`
      SELECT user_id FROM professionals WHERE id = ${professionalId}`)) as unknown as {
      user_id: string;
    }[];
    // A professional is picked from a conversation or a profile, so an unknown id is an error.
    if (!p) throw new ApiError('NOT_FOUND');
    const target = p.user_id;
    if (target === me || (await blockedBetween(tx, me, target))) return;
    await this.checkRoom(tx, boardId, { user: target });
    const [made] = (await tx.execute(sql`
      INSERT INTO board_members (board_id, user_id, role, invited_by, is_professional)
      VALUES (${boardId}, ${target}, ${role}, ${me}, true)
      ON CONFLICT (board_id, user_id) DO NOTHING
      RETURNING extract(epoch FROM created_at)::text AS at`)) as unknown as { at: string }[];
    if (!made) return;
    await this.log(tx, boardId, me, 'member_invited', { user_id: target, role });
    await this.notify(tx, me, target, boardId, `${target}:${made.at}`);
  }

  /**
   * PT-05 FR: the invited person hears about it (in the app, and by push on every ready device,
   * Android and iPhone alike). Only an existing account is reached. First name only, never the
   * board name. Per invitation: one after a removal or a leave notifies again.
   */
  private async notify(tx: Tx, me: string, to: string, boardId: string, key: string) {
    const [o] = (await tx.execute(sql`
      SELECT name FROM users WHERE id = ${me}`)) as unknown as { name: string | null }[];
    await this.notifications.emit(tx, {
      userId: to,
      copy: NTF.boardInvited(o?.name?.trim().split(/\s+/)[0] || 'Someone'),
      entity: { type: 'board', id: boardId },
      dedupeKey: `boardinvite:${boardId}:${key}`,
      actorUserId: me,
    });
  }

  /** At most BOARD_MEMBERS_MAX people including the owner; a repeat invitation is not counted. */
  private async checkRoom(
    tx: Tx,
    boardId: string,
    who: { user?: string; hash?: string },
  ): Promise<void> {
    const [row] = (await tx.execute(sql`
      SELECT count(*)::int AS n, bool_or(p.who = ${who.user ?? who.hash ?? ''}) AS already
        FROM (SELECT user_id::text AS who FROM board_members WHERE board_id = ${boardId}
              UNION ALL
              SELECT phone_hash FROM board_number_invites WHERE board_id = ${boardId}) p`)) as unknown as {
      n: number;
      already: boolean | null;
    }[];
    if (row?.already) return;
    if ((row?.n ?? 0) + 1 >= BOARD_MEMBERS_MAX) {
      throw new ApiError('LIMIT_REACHED', { limit: BOARD_MEMBERS_MAX });
    }
  }

  /**
   * Takes the invitation waiting for the caller's number on this board, if there is one, and lets
   * "Recent" name them from here on. The caller of this adds them to the board.
   */
  private async takeNumberInvite(
    tx: Tx,
    me: string,
    boardId: string,
  ): Promise<{ role: BoardMemberRole; invited_by: string } | null> {
    const hash = await this.myHash(tx, me);
    if (!hash) return null;
    const [n] = (await tx.execute(sql`
      DELETE FROM board_number_invites n
       USING boards b, (SELECT id AS user_id FROM users WHERE id = ${me}) m
       WHERE n.board_id = ${boardId} AND n.phone_hash = ${hash}
         AND b.id = n.board_id AND b.deleted_at IS NULL AND ${NOT_BLOCKED}
      RETURNING n.id, n.role::text AS role, n.invited_by`)) as unknown as {
      id: string;
      role: BoardMemberRole;
      invited_by: string;
    }[];
    if (!n) return null;
    await tx.execute(sql`
      UPDATE board_activity
         SET detail = (detail - 'invite_id') || jsonb_build_object('user_id', ${me}::text)
       WHERE board_id = ${boardId} AND detail->>'invite_id' = ${n.id}`);
    return n;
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
      if (!m) {
        // Not joined yet: the row the list shows is the invitation itself.
        const asked = (await tx.execute(sql`
          UPDATE board_number_invites SET role = ${body.role}
           WHERE board_id = ${boardId} AND id = ${userId} RETURNING id`)) as unknown as unknown[];
        if (asked.length === 0) throw new ApiError('NOT_FOUND');
        await this.log(tx, boardId, actor.userId, 'member_role_changed', {
          invite_id: userId,
          role: body.role,
        });
        return;
      }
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
   * DELETE /boards/{id}/members/{userId}: the owner removes anyone, or a member leaves or
   * declines their invitation (their own id). Effective on their next request. Items they added stay on the board.
   */
  async remove(actor: UserActor, boardId: string, userId: string): Promise<void> {
    await this.assertOn();
    const me = actor.userId;
    await this.db.transaction(async (tx) => {
      const leaving = userId === me;
      if (leaving) {
        // Declining an invitation: they never joined, so "Recent" gets no line about it.
        const declined = (await tx.execute(sql`
          DELETE FROM board_members
           WHERE board_id = ${boardId} AND user_id = ${me} AND status = 'invited'
          RETURNING user_id`)) as unknown as unknown[];
        if (declined.length > 0 || (await this.takeNumberInvite(tx, me, boardId))) {
          await this.notifications.answered(tx, me, 'NTF-65', boardId);
          return;
        }
      }
      if (leaving) await this.access.accessible(tx, me, boardId, 'viewer', true, true);
      else await this.access.owned(tx, me, boardId, true);
      const gone = (await tx.execute(sql`
        DELETE FROM board_members WHERE board_id = ${boardId} AND user_id = ${userId}
        RETURNING user_id`)) as unknown as unknown[];
      if (gone.length === 0) {
        const asked = (await tx.execute(sql`
          DELETE FROM board_number_invites WHERE board_id = ${boardId} AND id = ${userId}
          RETURNING id`)) as unknown as unknown[];
        if (asked.length === 0) throw new ApiError('NOT_FOUND');
        await this.log(tx, boardId, me, 'member_removed', { invite_id: userId });
        return;
      }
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
           AND b.id = m.board_id AND b.deleted_at IS NULL AND ${NOT_BLOCKED}
        RETURNING m.user_id`)) as unknown as unknown[];
      if (done.length === 0) {
        const asked = await this.takeNumberInvite(tx, actor.userId, boardId);
        if (!asked) throw new ApiError('BOARD_NOT_FOUND');
        await tx.execute(sql`
          INSERT INTO board_members (board_id, user_id, role, status, invited_by, accepted_at)
          VALUES (${boardId}, ${actor.userId}, ${asked.role}, 'active', ${asked.invited_by}, now())
          ON CONFLICT (board_id, user_id) DO NOTHING`);
      }
      await this.notifications.answered(tx, actor.userId, 'NTF-65', boardId);
      await this.log(tx, boardId, actor.userId, 'member_joined');
    });
    return this.list(actor, boardId);
  }

  /** GET /boards/invitations: the caller's unanswered invitations to live boards. */
  async invitations(actor: UserActor): Promise<BoardInvitations> {
    await this.assertOn();
    const me = actor.userId;
    const hash = await this.myHash(this.db, me);
    const rows = (await this.db.execute(sql`
      SELECT b.id AS board_id, b.name AS board_name,
             coalesce(nullif(o.name, ''), 'Tatva member') AS owner_name, m.role,
             to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS invited_at
        FROM (SELECT board_id, user_id, role::text AS role, created_at FROM board_members
               WHERE user_id = ${me} AND status = 'invited'
              UNION ALL
              SELECT n.board_id, u.id, n.role::text, n.created_at
                FROM board_number_invites n JOIN users u ON u.id = ${me}
               WHERE n.phone_hash = ${hash}) m
        JOIN boards b ON b.id = m.board_id AND b.deleted_at IS NULL
        JOIN users o ON o.id = b.owner_user_id
       WHERE ${NOT_BLOCKED}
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
       WHERE m.user_id = ${actor.userId} AND m.status = 'active' AND ${NOT_BLOCKED}
       ORDER BY b.last_edited_at DESC, b.id`)) as unknown as SharedWithMe['data'];
    return { data: rows };
  }

  /** GET /boards/{id}/as-member: the board as a collaborator sees it (the owner may read it too). */
  async view(actor: UserActor, boardId: string): Promise<BoardDetail> {
    await this.assertOn();
    const { board } = await this.access.accessible(this.db, actor.userId, boardId, 'viewer', true);
    return this.boards.detail(this.db, actor.userId, board);
  }

  /**
   * POST /boards/{id}/member-items (PT-05 FR-1): an editor adds an item to someone else's board, by
   * the same rules as the owner's save (kinds, limits, duplicates, screening); the owner may use it
   * too. One "items added" line goes in the activity list. A viewer or commenter reads 403.
   */
  async addItem(
    actor: UserActor,
    boardId: string,
    body: AddBoardItem,
    key: string | undefined,
  ): Promise<{ status: number; body: AddBoardItemResult; replayed: boolean }> {
    await this.assertOn();
    const result = await this.boards.addItem(actor, boardId, body, key, true);
    if (!result.replayed) {
      // The item and its kind, so the line can later say "3 ideas" and, once filed, its section.
      await this.log(this.db, boardId, actor.userId, 'items_added', {
        count: 1,
        item_id: result.body.item.id,
        item_kind: body.kind,
      });
    }
    return result;
  }

  /** DELETE /boards/{id}/member-items/{itemId}: an editor removes an item they added. */
  async removeItem(actor: UserActor, boardId: string, itemId: string): Promise<void> {
    await this.assertOn();
    await this.boards.removeItem(actor, boardId, itemId, true);
  }

  /**
   * GET /boards/{id}/added-by (FR-5): who added each item, for items not added by the owner, so a
   * screen can say "Added by Ravi". Names as members see them; a removed member's items keep it.
   */
  async addedBy(actor: UserActor, boardId: string): Promise<BoardAddedBy> {
    await this.assertOn();
    const { board } = await this.access.accessible(this.db, actor.userId, boardId, 'viewer', true);
    const rows = (await this.db.execute(sql`
      SELECT i.id AS item_id, coalesce(nullif(u.name, ''), 'Tatva member') AS name,
             (i.added_by_user_id = ${actor.userId}) AS mine
        FROM board_items i JOIN users u ON u.id = i.added_by_user_id
       WHERE i.board_id = ${boardId} AND i.added_by_user_id <> ${board.owner_user_id}
       ORDER BY i.sort_order, i.id`)) as unknown as BoardAddedBy['items'];
    return { board_id: boardId, items: rows };
  }

  // ---------------------------------------------------------------------------------------------
  // Invite links and privacy (FR-2, FR-6)

  /** GET /boards/{id}/privacy: any member. */
  async privacy(actor: UserActor, boardId: string): Promise<BoardPrivacyState> {
    await this.assertOn();
    await this.access.accessible(this.db, actor.userId, boardId, 'viewer', true);
    return this.privacyState(this.db, boardId);
  }

  /** "Private" means only the owner, so a board with anyone on it or invited reads as invite only. */
  private async privacyState(runner: Runner, boardId: string): Promise<BoardPrivacyState> {
    const [row] = (await runner.execute(sql`
      SELECT CASE WHEN b.privacy = 'private'
                   AND (EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = b.id)
                        OR EXISTS (SELECT 1 FROM board_number_invites n WHERE n.board_id = b.id))
                  THEN 'collaborative' ELSE b.privacy::text END AS privacy,
             (SELECT to_char(l.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                FROM board_invite_links l
               WHERE l.board_id = b.id AND l.revoked_at IS NULL AND l.expires_at > now()
               ORDER BY l.created_at DESC LIMIT 1) AS link_expires_at
        FROM boards b WHERE b.id = ${boardId}`)) as unknown as {
      privacy: BoardPrivacy;
      link_expires_at: string | null;
    }[];
    return { board_id: boardId, privacy: row!.privacy, link_expires_at: row!.link_expires_at };
  }

  /**
   * PUT /boards/{id}/privacy (owner): `public` is refused until PT-08 can check the rights of
   * every item (422 CANNOT_PUBLISH, "Publishing opens soon"); `private` also stops any invite link.
   */
  async setPrivacy(
    actor: UserActor,
    boardId: string,
    privacy: BoardPrivacy,
  ): Promise<BoardPrivacyState> {
    await this.assertOn();
    if (privacy === 'public') throw new ApiError('CANNOT_PUBLISH', { reason: 'publishing_soon' });
    return this.db.transaction(async (tx) => {
      await this.access.owned(tx, actor.userId, boardId, true);
      await tx.execute(
        sql`UPDATE boards SET privacy = ${privacy}::board_privacy WHERE id = ${boardId}`,
      );
      // Anything but `link` stops every invite link: "Invite only" must mean only the invited.
      if (privacy !== 'link') await this.revokeLinks(tx, boardId);
      return this.privacyState(tx, boardId);
    });
  }

  private async revokeLinks(runner: Runner, boardId: string): Promise<void> {
    await runner.execute(sql`
      UPDATE board_invite_links SET revoked_at = now()
       WHERE board_id = ${boardId} AND revoked_at IS NULL`);
  }

  /** POST /boards/{id}/invite-link (owner): a new 7-day view-only link; older ones stop. */
  async createLink(actor: UserActor, boardId: string): Promise<BoardInviteLink> {
    await this.assertOn();
    const token = randomBytes(32).toString('base64url');
    const hash = createHash('sha256').update(token).digest('hex');
    return this.db.transaction(async (tx) => {
      await this.access.owned(tx, actor.userId, boardId, true);
      await this.revokeLinks(tx, boardId);
      const [row] = (await tx.execute(sql`
        INSERT INTO board_invite_links (board_id, token_hash, created_by, expires_at)
        VALUES (${boardId}, ${hash}, ${actor.userId},
                now() + make_interval(days => ${BOARD_INVITE_LINK_DAYS}))
        RETURNING to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS expires_at`)) as unknown as {
        expires_at: string;
      }[];
      await tx.execute(sql`UPDATE boards SET privacy = 'link' WHERE id = ${boardId}`);
      return { token, expires_at: row!.expires_at };
    });
  }

  /** DELETE /boards/{id}/invite-link (owner): the link stops at once; the board is invite only. */
  async revokeLink(actor: UserActor, boardId: string): Promise<BoardPrivacyState> {
    await this.assertOn();
    return this.db.transaction(async (tx) => {
      await this.access.owned(tx, actor.userId, boardId, true);
      await this.revokeLinks(tx, boardId);
      await tx.execute(sql`
        UPDATE boards SET privacy = 'collaborative' WHERE id = ${boardId} AND privacy = 'link'`);
      return this.privacyState(tx, boardId);
    });
  }

  /**
   * POST /boards/invite-links/join: a live link makes the caller a viewer (an existing member keeps
   * their role). Unknown, expired and revoked links, a deleted board and a blocked pair all read the
   * same 404. The 8-person limit applies.
   */
  async joinByLink(actor: UserActor, token: string): Promise<JoinedBoard> {
    await this.assertOn();
    const hash = createHash('sha256').update(token).digest('hex');
    const me = actor.userId;
    return this.db.transaction(async (tx) => {
      const [link] = (await tx.execute(sql`
        SELECT l.board_id, b.owner_user_id, l.created_by
          FROM board_invite_links l JOIN boards b ON b.id = l.board_id AND b.deleted_at IS NULL
         WHERE l.token_hash = ${hash} AND l.revoked_at IS NULL AND l.expires_at > now()
         FOR UPDATE OF b`)) as unknown as {
        board_id: string;
        owner_user_id: string;
        created_by: string;
      }[];
      if (!link || (await blockedBetween(tx, me, link.owner_user_id))) {
        throw new ApiError('BOARD_NOT_FOUND');
      }
      if (link.owner_user_id === me) return { board_id: link.board_id, role: 'editor' };
      const [had] = (await tx.execute(sql`
        SELECT role::text AS role, status::text AS status FROM board_members
         WHERE board_id = ${link.board_id} AND user_id = ${me}`)) as unknown as {
        role: BoardMemberRole;
        status: string;
      }[];
      if (had?.status === 'active') return { board_id: link.board_id, role: had.role };
      const asked = had ? null : await this.takeNumberInvite(tx, me, link.board_id);
      if (had) {
        await tx.execute(sql`
          UPDATE board_members SET status = 'active', accepted_at = now()
           WHERE board_id = ${link.board_id} AND user_id = ${me}`);
      } else {
        if (!asked) await this.checkRoom(tx, link.board_id, { user: me });
        await tx.execute(sql`
          INSERT INTO board_members (board_id, user_id, role, status, invited_by, accepted_at)
          VALUES (${link.board_id}, ${me}, ${asked?.role ?? 'viewer'}, 'active',
                  ${asked?.invited_by ?? link.created_by}, now())`);
      }
      await this.log(tx, link.board_id, me, 'member_joined', { via: 'link' });
      return { board_id: link.board_id, role: had?.role ?? asked?.role ?? 'viewer' };
    });
  }

  /**
   * GET /boards/{id}/activity: the newest lines, names as members see them. Adds made together are
   * one line, and it names the section they went to by its name now (FR-8).
   */
  async activity(actor: UserActor, boardId: string): Promise<BoardActivity> {
    await this.assertOn();
    await this.access.accessible(this.db, actor.userId, boardId, 'viewer', true);
    const rows = (await this.db.execute(sql`
      SELECT a.id, a.kind,
             coalesce(nullif(u.name, ''), CASE WHEN u.id IS NULL THEN NULL ELSE 'Tatva member' END)
               AS actor_name,
             CASE WHEN s.id IS NULL THEN NULL
                  WHEN EXISTS (SELECT 1 FROM board_activity j
                                WHERE j.board_id = a.board_id AND j.kind = 'member_joined'
                                  AND j.actor_user_id = s.id)
                    OR EXISTS (SELECT 1 FROM board_members bm
                                WHERE bm.board_id = a.board_id AND bm.user_id = s.id
                                  AND bm.is_professional)
                  THEN coalesce(nullif(s.name, ''), 'Tatva member') END AS subject_name,
             a.detail->>'role' AS role,
             (a.detail->>'count')::int AS count, a.actor_user_id,
             CASE WHEN a.kind = 'items_added'
                  THEN coalesce(bs.name, a.detail->>'section_name') END AS section_name,
             coalesce(a.detail->>'item_kind' IN ('idea', 'library_design'), false) AS ideas,
             to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at
        FROM board_activity a
        LEFT JOIN users u ON u.id = a.actor_user_id
        LEFT JOIN users s ON s.id = (a.detail->>'user_id')::uuid
        LEFT JOIN board_sections bs
          ON bs.board_id = a.board_id AND bs.id = (a.detail->>'section_id')::uuid
       WHERE a.board_id = ${boardId}
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT ${ACTIVITY_READ}`)) as unknown as ActivityRow[];
    const named = clientHasFeature(CLIENT_FEATURE.boardActivity);
    return {
      board_id: boardId,
      data: joinAdds(rows, ACTIVITY_SHOWN).map((r) => ({
        id: r.id,
        kind: r.kind,
        actor_name: r.actor_name,
        subject_name: r.subject_name,
        role: r.role ?? null,
        count: r.count,
        ...(named ? { section_name: r.section_name, ideas: r.ideas } : {}),
        created_at: r.created_at,
      })),
    };
  }
}
