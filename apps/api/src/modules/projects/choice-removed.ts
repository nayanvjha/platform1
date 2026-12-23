import { sql, type SQL } from 'drizzle-orm';

/**
 * INT-02: the member chose this picture for a room and then took the choice back, and has not chosen
 * it again. It stays among what is saved in the project, but is not offered to, or sent to, a
 * professional. `asset` is the alias of the `project_assets` row in the caller's query.
 */
export function choiceRemoved(asset: 'a' | 'pa'): SQL {
  const id = sql.raw(`${asset}.id`);
  return sql`(EXISTS (SELECT 1 FROM project_ai_selections ps
                       WHERE ps.asset_id = ${id} AND ps.removed_at IS NOT NULL)
          AND NOT EXISTS (SELECT 1 FROM project_ai_selections ps
                           WHERE ps.asset_id = ${id} AND ps.removed_at IS NULL))`;
}
