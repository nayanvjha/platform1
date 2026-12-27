import { sql, type SQL } from 'drizzle-orm';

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

/** Gives a held page back; one its owner withdrew meanwhile stays withdrawn. */
export function releasePublication(id: string): SQL {
  return sql`WITH release AS (
               UPDATE publications SET status = 'published' WHERE id = ${id} AND status = 'held')
             INSERT INTO publication_events (publication_id, kind) VALUES (${id}, 'released')`;
}
