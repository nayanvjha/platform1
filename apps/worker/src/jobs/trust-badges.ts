import { evaluateBadges } from '@tatva/contracts';
import { badgeFacts, badgesSwitchOn, professionalCompleteSql } from '@tatva/db';
import type { Sql } from 'postgres';
import { runnerOf } from '../media/portfolio-hook';

/**
 * HZ-11 FR-2: every day, grant the badges the facts now support and close the ones they no longer
 * do. A staff hold blocks a new grant until it ends. Idempotent. Does nothing while
 * `mvx_trust_badges` is off.
 */
export const TRUST_BADGES_JOB = 'hz11-trust-badges';

export async function runTrustBadges(sql: Sql): Promise<{ granted: number; removed: number }> {
  return await sql.begin(async (tx) => {
    const run = runnerOf(tx);
    if (!(await badgesSwitchOn(run))) return { granted: 0, removed: 0 };

    // Since when each profile has met the minimum without a break.
    await tx.unsafe(`
      DELETE FROM professional_complete_since cs
       WHERE NOT EXISTS (SELECT 1 FROM professionals pr WHERE pr.id = cs.professional_id
                           AND pr.deleted_at IS NULL AND ${professionalCompleteSql('pr')})`);
    await tx.unsafe(`
      INSERT INTO professional_complete_since (professional_id)
      SELECT pr.id FROM professionals pr
       WHERE pr.deleted_at IS NULL AND ${professionalCompleteSql('pr')}
      ON CONFLICT (professional_id) DO NOTHING`);

    const rows = await badgeFacts(run, null);
    const holds = await tx<{ professional_id: string; badge: string }[]>`
      SELECT professional_id, badge FROM professional_badges WHERE held_until > now()`;
    const live = await tx<{ professional_id: string; badge: string }[]>`
      SELECT professional_id, badge FROM professional_badges WHERE revoked_at IS NULL`;
    const key = (p: string, b: string) => `${p}:${b}`;
    const held = new Set(holds.map((h) => key(h.professional_id, h.badge)));
    const open = new Map(live.map((l) => [key(l.professional_id, l.badge), l]));

    let granted = 0;
    for (const { professionalId, facts } of rows) {
      for (const badge of evaluateBadges(facts)) {
        const k = key(professionalId, badge.code);
        if (!badge.held) continue;
        const has = open.delete(k);
        if (has || held.has(k)) continue;
        await tx`
          INSERT INTO professional_badges (professional_id, badge, basis)
          VALUES (${professionalId}, ${badge.code}, ${JSON.stringify(badge.basis)}::jsonb)
          ON CONFLICT DO NOTHING`;
        granted += 1;
      }
    }
    // Whatever is still open is no longer supported: the rule failed, or the account is not active.
    for (const gone of open.values()) {
      await tx`
        UPDATE professional_badges SET revoked_at = now()
         WHERE professional_id = ${gone.professional_id} AND badge = ${gone.badge}
           AND revoked_at IS NULL`;
    }
    return { granted, removed: open.size };
  });
}
