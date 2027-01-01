import { professionalPublicSql } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { Tx } from '../../common/database/transaction';

/**
 * Whether homeowners can find this professional now, by the rule every public page uses. Verified is
 * not enough while `mvx_pro_gate` is on (HZ-02 FR-3), so a notice asks here before it says so.
 */
export async function listedNow(tx: Tx, professionalId: string): Promise<boolean> {
  const [row] = await tx.execute<{ listed: boolean }>(sql`
    SELECT ${sql.raw(professionalPublicSql('pr', 'u'))} AS listed
      FROM professionals pr JOIN users u ON u.id = pr.user_id
     WHERE pr.id = ${professionalId}`);
  return row?.listed === true;
}
