import type { Sql } from 'postgres';
import type { Actor } from '../../common/access/access.guard';

/**
 * SAFETY-003 for the profile's sub-reads (claims, extras, page facts, reviews, proof): neither side
 * of a block sees the other, as on the profile itself. `ownerColumn` is a column the caller writes in
 * code, never input. A guest passes.
 */
export function notBlockedSql(sql: Sql, actor: Actor | undefined, ownerColumn: 'pr.user_id') {
  const viewer = actor?.kind === 'user' ? actor.userId : null;
  const owner = sql.unsafe(ownerColumn);
  return sql`NOT EXISTS (
    SELECT 1 FROM blocks bk
     WHERE (bk.blocker_user_id = ${viewer}::uuid AND bk.blocked_user_id = ${owner})
        OR (bk.blocker_user_id = ${owner} AND bk.blocked_user_id = ${viewer}::uuid))`;
}
