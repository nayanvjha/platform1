/**
 * The facts a push decision needs (P11-PLAN §6, 11 §3.1 lines 132 and 140), read the same way when
 * the notice is written (API, inside its transaction) and again just before sending (worker). The
 * rule itself is `pushDecision` in `@tatva/core`; this file only reads.
 */
import { JOURNEY_PUSH_CODES, quietUntil } from '@tatva/core';
import { blockedBetweenSql } from './blocks';
import type { SqlRunner } from './portfolio-hold';

export interface PushFacts {
  state: 'pending_consent' | 'active' | 'suspended' | 'deletion_pending' | 'deleted';
  /** A block either way between the actor and the recipient (NQA-06); false with no actor. */
  blocked: boolean;
  /** No push preference row turns this group off (a missing row is on). */
  groupEnabled: boolean;
  /** The latest consent row naming the optional `notifications` purpose gave it (D-P11-07). */
  consented: boolean;
}

/** $1 recipient, $2 actor (nullable), $3 group. */
const FACTS_SQL = `
  SELECT u.status::text AS state,
         ${blockedBetweenSql('u.id', 'a.id')} AS blocked,
         NOT EXISTS (SELECT 1 FROM notification_preferences p
                      WHERE p.user_id = u.id AND p.event_group = $3::notification_group
                        AND p.channel = 'push' AND NOT p.enabled) AS group_enabled,
         coalesce((SELECT c.action = 'given' FROM consents c
                    WHERE c.user_id = u.id AND 'notifications' = ANY (c.purposes)
                    ORDER BY c.created_at DESC, c.id DESC LIMIT 1), false) AS consented
    FROM users u
    LEFT JOIN users a ON a.id = $2::uuid
   WHERE u.id = $1::uuid`;

export async function pushFacts(
  run: SqlRunner,
  userId: string,
  actorUserId: string | null,
  group: string,
): Promise<PushFacts | null> {
  const [row] = await run(FACTS_SQL, [userId, actorUserId, group]);
  if (!row) return null;
  return {
    state: row.state as PushFacts['state'],
    blocked: Boolean(row.blocked),
    groupEnabled: Boolean(row.group_enabled),
    consented: Boolean(row.consented),
  };
}

/** Devices that can take a push now: a token and permission granted or provisional. */
export async function readyDevices(
  run: SqlRunner,
  userId: string,
): Promise<{ id: string; platform: 'android' | 'ios' }[]> {
  const rows = await run(
    `SELECT id, platform::text AS platform FROM devices
      WHERE user_id = $1::uuid AND push_token IS NOT NULL
        AND os_permission IN ('granted', 'provisional')
      ORDER BY created_at, id`,
    [userId],
  );
  return rows.map((r) => ({ id: String(r.id), platform: r.platform as 'android' | 'ios' }));
}

/**
 * The recipient has already read everything the other person sent in the conversation (D-P11-09,
 * D-P11-29): their thread is open or they read it since the notice was written, so a message push
 * would only repeat what they have seen. Hidden messages and their own never count.
 */
export async function conversationRead(
  run: SqlRunner,
  userId: string,
  conversationId: string,
): Promise<boolean> {
  const [row] = await run(
    `SELECT NOT EXISTS (
              SELECT 1 FROM messages um
                LEFT JOIN messages mk ON mk.id = CASE WHEN c.homeowner_user_id = $1::uuid
                                                      THEN c.homeowner_last_read_message_id
                                                      ELSE c.professional_last_read_message_id END
               WHERE um.conversation_id = c.id AND um.moderation_hidden_at IS NULL
                 AND um.sender_user_id IS DISTINCT FROM $1::uuid
                 AND (mk.id IS NULL OR (um.created_at, um.id) > (mk.created_at, mk.id))) AS read
       FROM conversations c WHERE c.id = $2::uuid`,
    [userId, conversationId],
  );
  return Boolean(row?.read);
}

/**
 * INT-08 FR-9: how many notices this member has not read. The bell (`GET /me/badges`) and the number
 * on the app icon (the push worker) both read it here, so they never disagree.
 */
export async function unreadNoticeCount(run: SqlRunner, userId: string): Promise<number> {
  const [row] = await run(
    `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1::uuid AND read_at IS NULL`,
    [userId],
  );
  return Number(row?.n ?? 0);
}

/** INT-08: the switch for quiet hours and the notices of a job's stages. */
export async function journeyNoticesOn(run: SqlRunner): Promise<boolean> {
  const [row] = await run(
    `SELECT coalesce((SELECT (value->>'enabled')::boolean FROM settings
                       WHERE key = 'features.mvx_journey_notices'), false) AS enabled`,
    [],
  );
  return row?.enabled === true;
}

/**
 * INT-08 FR-7: when a push of this code may first go, for both places that write one (the API's
 * `NotificationService` and the worker's `emitMemberNotice`). Now, unless it is about a job's stage,
 * it is night in India and the switch is on; then 08:00, when the push sweeper picks it up.
 */
export async function pushSendAt(
  run: SqlRunner,
  code: string,
  now: Date = new Date(),
): Promise<Date> {
  if (!JOURNEY_PUSH_CODES.has(code)) return now;
  const morning = quietUntil(now);
  return morning && (await journeyNoticesOn(run)) ? morning : now;
}
