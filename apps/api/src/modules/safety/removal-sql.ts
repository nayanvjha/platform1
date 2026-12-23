import { sql, type SQL } from 'drizzle-orm';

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
