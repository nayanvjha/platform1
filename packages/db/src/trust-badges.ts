import { BADGE_RULES, type BadgeFacts } from '@tatva/contracts';
import type { SqlRunner } from './portfolio-hold';
import { professionalCompleteSql } from './visibility';

/**
 * HZ-11: the recorded facts behind the badges, read the same way by the API (which shows a badge
 * only while they hold) and the daily job (which grants and revokes).
 */
export async function badgesSwitchOn(run: SqlRunner): Promise<boolean> {
  const [row] = await run(
    `SELECT coalesce((value->>'enabled')::boolean, false) AS enabled
       FROM settings WHERE key = 'features.mvx_trust_badges'`,
    [],
  );
  return row?.enabled === true;
}

export interface ProfessionalBadgeFacts {
  professionalId: string;
  facts: BadgeFacts;
}

/**
 * Facts for the given professionals, or every one (`null`). A deleted professional or an account
 * that is not active (suspended, being deleted) is left out: it holds no badge.
 */
export async function badgeFacts(
  run: SqlRunner,
  ids: readonly string[] | null,
): Promise<ProfessionalBadgeFacts[]> {
  const rows = await run(
    `SELECT pr.id, pr.verification_status::text = 'verified' AS verified,
            EXISTS (SELECT 1 FROM professional_claims cl WHERE cl.professional_id = pr.id
                      AND cl.kind = 'coa' AND cl.state = 'verified') AS coa,
            rp.n AS reply_sample, rp.median_s,
            (SELECT count(*)::int FROM projects p WHERE p.professional_id = pr.id
                AND p.accepted_at IS NOT NULL
                AND p.status IN ('active', 'handover', 'closed')) AS jobs,
            rv.n AS reviews, rv.average,
            CASE WHEN ${professionalCompleteSql('pr')}
                 THEN (SELECT floor(extract(epoch FROM now() - cs.since) / 86400)::int
                         FROM professional_complete_since cs WHERE cs.professional_id = pr.id)
            END AS complete_days
       FROM professionals pr
       JOIN users u ON u.id = pr.user_id AND u.status = 'active'
       CROSS JOIN LATERAL (
         SELECT count(*)::int AS n,
                round(percentile_cont(0.5) WITHIN GROUP (ORDER BY greatest(
                  extract(epoch FROM c.first_reply_at - coalesce(c.reopened_at, c.created_at)), 0)))::int AS median_s
           FROM conversations c
          WHERE c.professional_id = pr.id AND c.first_reply_at IS NOT NULL
            AND coalesce(c.reopened_at, c.created_at)
                > now() - interval '${BADGE_RULES.replyWindowDays} days') rp
       CROSS JOIN LATERAL (
         SELECT count(*)::int AS n, avg(r.rating)::float8 AS average
           FROM professional_reviews r
          WHERE r.professional_id = pr.id AND r.status = 'published'
            AND r.created_at > now() - interval '${BADGE_RULES.reviewWindowDays} days') rv
      WHERE pr.deleted_at IS NULL
        AND ($1::text IS NULL OR pr.id = ANY (string_to_array($1::text, ',')::uuid[]))`,
    [ids === null ? null : ids.join(',')],
  );
  return rows.map((r) => ({
    professionalId: String(r.id),
    facts: {
      verified: r.verified === true,
      coaChecked: r.coa === true,
      replySample: Number(r.reply_sample),
      medianFirstReplyS: r.median_s == null ? null : Number(r.median_s),
      jobs: Number(r.jobs),
      reviewCount: Number(r.reviews),
      reviewAverage: r.average == null ? null : Number(r.average),
      completeDays: r.complete_days == null ? null : Number(r.complete_days),
    },
  }));
}
