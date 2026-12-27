import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  IntelligenceVersion,
  RoomShareContent,
  budgetSaid,
  type QuoteCheckBody,
  type QuoteCheckResult,
  type RoomSend,
  type RoomShareList,
  type RoomSharePreview,
  type RoomShareSend,
  type SharedRooms,
} from '@tatva/contracts';
import { canonicalJson } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import type { Runner } from '../conversations/conversation-views';
import { ConsultationService } from '../conversations/consultation.service';
import { ConversationsService } from '../conversations/conversations.service';
import { rowsOf } from './room-db';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { RoomEngineService } from './room-engine.service';

const iso = (v: string | Date) => new Date(v).toISOString();
/** After storage and back, the same content has the same fingerprint. */
const fingerprintOf = (c: RoomShareContent) =>
  createHash('sha256').update(canonicalJson(c)).digest('hex');

type Choice = Pick<RoomShareSend, 'room_id' | 'version' | 'with_price' | 'with_budget'>;

/**
 * One kept room, shown to one professional. Nothing is shared by reading a preview; sharing
 * happens inside the consultation request, and only with the fingerprint of what was read. What was
 * shared is a copy: a later change of the room is not seen until it is sent too. Taking it back
 * empties the copy.
 */
@Injectable()
export class RoomSharesService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly engine: RoomEngineService,
    private readonly conversations: ConversationsService,
    private readonly consultations: ConsultationService,
    private readonly audit: AuditService,
  ) {}

  /** One kept version of the caller's own room, with the budget they gave for it. */
  private async kept(run: Runner, me: string, id: string, n: number) {
    const [row] = await rowsOf<{ version: unknown; facts: unknown }>(
      run,
      sql`SELECT v.body AS version, r.body->'facts' AS facts
            FROM home_rooms r
            JOIN home_room_versions v
              ON v.owner_user_id = r.owner_user_id AND v.room_id = r.id AND v.n = ${n}
            JOIN home_plans p ON p.id = r.plan_id AND p.owner_user_id = r.owner_user_id
             AND p.deleted_at IS NULL
            JOIN home_projects hp ON hp.id = p.project_id AND hp.deleted_at IS NULL
           WHERE r.owner_user_id = ${me} AND r.id = ${id}`,
    );
    if (!row) throw new ApiError('NOT_FOUND');
    const facts = Array.isArray(row.facts) ? (row.facts as { field: string }[]) : [];
    return {
      version: IntelligenceVersion.parse(row.version),
      budget_paise: budgetSaid({ facts }),
    };
  }

  private async content(me: string, c: Choice) {
    const { version, budget_paise } = await this.kept(this.handle.db, me, c.room_id, c.version);
    const content = await this.engine.share({
      version,
      with_price: c.with_price,
      budget_paise: c.with_budget ? budget_paise : null,
    });
    return { content, fingerprint: fingerprintOf(content), budget_known: budget_paise !== null };
  }

  async preview(actor: UserActor, c: Choice): Promise<RoomSharePreview> {
    await this.flags.assertOn('lab_send_room');
    return this.content(actor.userId, c);
  }

  /**
   * Worked out before the request takes its locks: the engine can take seconds. Refused when it is
   * not what the person read.
   */
  private async prepare(actor: UserActor, send: RoomShareSend): Promise<RoomShareContent> {
    await this.flags.assertOn('lab_send_room');
    const { content, fingerprint } = await this.content(actor.userId, send);
    if (fingerprint !== send.fingerprint)
      throw new ApiError(
        'INVALID_STATE',
        { reason: 'room_changed' },
        'What would be shared is not what you read. Read it again before you send it.',
      );
    return content;
  }

  /** The request and the room go together, or neither goes. */
  async send(actor: UserActor, id: string, body: RoomSend, key: string | undefined) {
    if (body.share.room_id !== id) throw new ApiError('NOT_FOUND');
    const content = await this.prepare(actor, body.share);
    return this.consultations.create(actor, body.consultation, key, {
      body: body.share,
      run: (tx, conversationId) => this.shareIn(tx, actor, conversationId, body.share, content),
    });
  }

  /** Inside the consultation request, so there is never a share without the request or without a yes. */
  private async shareIn(
    tx: Tx,
    actor: UserActor,
    conversationId: string,
    send: RoomShareSend,
    content: RoomShareContent,
  ): Promise<void> {
    const me = actor.userId;
    // The same room sent again to the same person replaces what they have.
    await tx.execute(sql`
      UPDATE room_shares SET content = NULL, withdrawn_at = now()
       WHERE conversation_id = ${conversationId} AND owner_user_id = ${me}
         AND room_id = ${send.room_id} AND withdrawn_at IS NULL`);
    const [row] = await rowsOf<{ id: string }>(
      tx,
      sql`INSERT INTO room_shares (conversation_id, owner_user_id, room_id, version, with_price,
                                   with_budget, content, fingerprint)
          VALUES (${conversationId}, ${me}, ${send.room_id}, ${send.version}, ${send.with_price},
                  ${send.with_budget}, ${JSON.stringify(content)}::jsonb, ${send.fingerprint})
          RETURNING id`,
    );
    await this.audit.write(tx, {
      actor: { actorType: 'user', actorId: me },
      action: 'room.shared',
      entityType: 'room_share',
      entityId: row!.id,
      after: {
        version: send.version,
        with_price: send.with_price,
        with_budget: send.with_budget,
      },
    });
  }

  /** The owner's list: who has this room, and who had it. */
  async list(actor: UserActor, roomId: string): Promise<RoomShareList> {
    await this.flags.assertOn('lab_send_room');
    const rows = await rowsOf<
      Omit<RoomShareList['data'][number], 'shared_at' | 'withdrawn_at'> & {
        created_at: string | Date;
        withdrawn_at: string | Date | null;
      }
    >(
      this.handle.db,
      sql`SELECT s.id, s.conversation_id, p.display_name AS professional, s.version, s.with_price,
                 s.with_budget, s.created_at, s.withdrawn_at
            FROM room_shares s
            JOIN conversations c ON c.id = s.conversation_id
            LEFT JOIN professionals p ON p.id = c.professional_id
           WHERE s.owner_user_id = ${actor.userId} AND s.room_id = ${roomId}
           ORDER BY s.created_at DESC, s.id LIMIT 100`,
    );
    return {
      data: rows.map(({ created_at, withdrawn_at, ...r }) => ({
        ...r,
        shared_at: iso(created_at),
        withdrawn_at: withdrawn_at && iso(withdrawn_at),
      })),
    };
  }

  /** Taking it back twice is one taking back. */
  async withdraw(actor: UserActor, id: string): Promise<void> {
    await this.flags.assertOn('lab_send_room');
    await this.handle.db.transaction(async (tx) => {
      const [row] = await rowsOf<{ withdrawn: boolean }>(
        tx,
        sql`SELECT withdrawn_at IS NOT NULL AS withdrawn FROM room_shares
             WHERE id = ${id} AND owner_user_id = ${actor.userId} FOR UPDATE`,
      );
      if (!row) throw new ApiError('NOT_FOUND');
      if (row.withdrawn) return;
      await tx.execute(
        sql`UPDATE room_shares SET content = NULL, withdrawn_at = now() WHERE id = ${id}`,
      );
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: 'room.share_withdrawn',
        entityType: 'room_share',
        entityId: id,
        after: {},
      });
    });
  }

  /** What either side of a conversation reads of the rooms in it. */
  async inConversation(actor: UserActor, conversationId: string): Promise<SharedRooms> {
    await this.flags.assertOn('lab_send_room');
    await this.conversations.participant(this.handle.db, actor, conversationId);
    const rows = await rowsOf<{
      id: string;
      mine: boolean;
      content: unknown;
      created_at: string | Date;
      withdrawn_at: string | Date | null;
    }>(
      this.handle.db,
      sql`SELECT id, owner_user_id = ${actor.userId} AS mine, content, created_at, withdrawn_at
            FROM room_shares
           WHERE conversation_id = ${conversationId}
           ORDER BY created_at DESC, id LIMIT 20`,
    );
    return {
      data: rows.map((r) => ({
        id: r.id,
        shared_at: iso(r.created_at),
        withdrawn_at: r.withdrawn_at && iso(r.withdrawn_at),
        mine: r.mine,
        content: r.content === null ? null : RoomShareContent.parse(r.content),
      })),
    };
  }

  /** A quotation beside the person's own plan. The quotation is read and not kept. */
  async quotation(actor: UserActor, id: string, body: QuoteCheckBody): Promise<QuoteCheckResult> {
    await this.flags.assertOn('lab_quote_check');
    const { version } = await this.kept(this.handle.db, actor.userId, id, body.version);
    return this.engine.quote({ version, lines: body.lines });
  }
}
