import { sql, type SQL } from 'drizzle-orm';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';

/**
 * PT-10: SQL shared by the counter-notice, the appeals and the staff queue. Each takes the alias of
 * a `removal_requests` row; the alias is always a constant in our code, never input.
 */

/** The member whose content a removal request names; NULL when the row no longer exists. */
export const removalOwnerSql = (alias: string): SQL => {
  const rr = sql.raw(alias);
  return sql`(CASE ${rr}.target_kind
    WHEN 'file' THEN (SELECT owner_user_id FROM files WHERE id = ${rr}.target_id)
    WHEN 'board' THEN (SELECT owner_user_id FROM boards WHERE id = ${rr}.target_id)
    WHEN 'portfolio_project' THEN (
      SELECT pr.user_id FROM portfolio_projects pp JOIN professionals pr ON pr.id = pp.professional_id
       WHERE pp.id = ${rr}.target_id)
  END)`;
};

/** A removal that still keeps its target down: decided `removed` and not overturned on appeal. */
export const removalStandsSql = (alias: string): SQL => {
  const rr = sql.raw(alias);
  return sql`(${rr}.status = 'resolved' AND ${rr}.resolution = 'removed'
              AND ${rr}.appeal_state IS DISTINCT FROM 'overturned')`;
};

/**
 * FR-6: an open rights case that staff found valid holds this content now. `id` is the target's id:
 * a parameter, or a column of the query around it.
 */
export const rightsHoldStandsSql = (
  kind: 'file' | 'portfolio_project' | 'board',
  targetId: SQL,
): SQL => sql`EXISTS (
  SELECT 1 FROM removal_requests held
   WHERE held.target_kind = ${kind}::removal_target_kind AND held.target_id = ${targetId}
     AND held.rights_held_at IS NOT NULL AND held.status <> 'resolved')`;

/** A board held by a rights case is not shared again while the case is open. */
export async function refuseHeldBoard(tx: Pick<Tx, 'execute'>, boardId: string): Promise<void> {
  const [row] = (await tx.execute(
    sql`SELECT ${rightsHoldStandsSql('board', sql`${boardId}::uuid`)} AS held`,
  )) as unknown as { held: boolean }[];
  if (row?.held) throw new ApiError('INVALID_STATE', { rights_case: true });
}

/**
 * FR-9: how many rights-holder cases on the same member's content came before this one; NULL for
 * any other kind of case. A count for staff only: no rule acts on it.
 */
export const earlierRightsNoticesSql = (alias: string): SQL => {
  const rr = sql.raw(alias);
  return sql`(CASE WHEN ${rr}.kind = 'rights_holder' THEN (
    SELECT count(*)::int FROM removal_requests e
     WHERE e.kind = 'rights_holder' AND e.id <> ${rr}.id
       AND (e.received_at, e.id) < (${rr}.received_at, ${rr}.id)
       AND ${removalOwnerSql('e')} = ${removalOwnerSql(alias)}) END)`;
};
