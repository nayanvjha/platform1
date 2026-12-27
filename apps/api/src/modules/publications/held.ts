import { sql, type SQL } from 'drizzle-orm';
import type { Tx } from '../../common/database/transaction';

/**
 * PT-10: whether staff or reports hold this published page now: its last hold or release. Read from the
 * events and not the status, so an owner who withdraws a held page does not end the hold.
 */
export function publicationHeld(publicationId: SQL): SQL {
  return sql`coalesce((SELECT he.kind = 'held' FROM publication_events he
                        WHERE he.publication_id = ${publicationId} AND he.kind IN ('held', 'released')
                        ORDER BY he.at DESC LIMIT 1), false)`;
}

/** Holds a page: a published one stops being shown; a withdrawn one stays withdrawn. */
export function holdPublication(id: string): SQL {
  return sql`WITH hold AS (
               UPDATE publications SET status = 'held' WHERE id = ${id} AND status = 'published')
             INSERT INTO publication_events (publication_id, kind) VALUES (${id}, 'held')`;
}

/**
 * Gives back the pages a rights hold took down with their board (PT-10 FR-6), except one that an open
 * report or a standing staff hide keeps down too.
 */
export async function releasePublications(tx: Tx, ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    await tx.execute(sql`SELECT 1 FROM publications WHERE id = ${id} FOR UPDATE`);
    const [row] = (await tx.execute(sql`
      SELECT ${publicationHeld(sql`${id}::uuid`)}
         AND NOT EXISTS (SELECT 1 FROM reports r
                          WHERE r.target_type::text = 'publication' AND r.target_id = ${id}
                            AND r.auto_hidden_at IS NOT NULL AND r.status IN ('open', 'in_review'))
         AND NOT EXISTS (SELECT 1 FROM moderation_actions h
                          WHERE h.target_type::text = 'publication' AND h.target_id = ${id}
                            AND h.action = 'hide' AND h.source = 'staff'
                            AND NOT EXISTS (SELECT 1 FROM moderation_actions b
                                             WHERE b.target_type = h.target_type
                                               AND b.target_id = h.target_id
                                               AND b.action = 'restore'
                                               AND b.created_at > h.created_at)) AS free`)) as unknown as {
      free: boolean;
    }[];
    if (row?.free) await tx.execute(releasePublication(id));
  }
}

/** Gives a held page back; one its owner withdrew meanwhile stays withdrawn. */
export function releasePublication(id: string): SQL {
  return sql`WITH release AS (
               UPDATE publications SET status = 'published' WHERE id = ${id} AND status = 'held')
             INSERT INTO publication_events (publication_id, kind) VALUES (${id}, 'released')`;
}
