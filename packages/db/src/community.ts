import type { CommunityLimitsSetting } from '@tatva/contracts';
import { blockedBetweenSql } from './blocks';
import type { SqlRunner } from './portfolio-hold';
import { professionalPublicSql, projectPublicSql, readyImageSql } from './visibility';

/**
 * PT-09: the rules of follows and photo questions that the API and the worker share.
 */

export type CommunitySwitch = 'mvx_community_follows' | 'mvx_photo_questions';

/** The stored switch, for the worker (the API asks its feature flag service). */
export async function communitySwitchOn(run: SqlRunner, name: CommunitySwitch): Promise<boolean> {
  const [row] = await run(
    `SELECT coalesce((value->>'enabled')::boolean, false) AS enabled FROM settings WHERE key = $1`,
    [`features.${name}`],
  );
  return row?.enabled === true;
}

/** A project has at least one photo a homeowner may see. `project` aliases `portfolio_projects`. */
export const hasReadyPhotoSql = (project: string): string => `EXISTS (
  SELECT 1 FROM portfolio_images rp_i JOIN files rp_f ON rp_f.id = rp_i.file_id
   WHERE rp_i.project_id = ${project}.id AND ${readyImageSql('rp_i', 'rp_f')})`;

/**
 * The status a question has now, whatever the sweep has done yet: a waiting question whose time has
 * run out, or whose professional is suspended, hidden or no longer public, reads as expired. `q`
 * aliases `photo_questions`, `pr` its professional and `pu` that professional's user.
 */
export const questionStatusSql = (q: string, pr: string, pu: string): string => `
  (CASE WHEN ${q}.status = 'waiting'
         AND (${q}.expires_at <= now() OR NOT ${professionalPublicSql(pr, pu)})
        THEN 'expired' ELSE ${q}.status END)`;

export interface ExpiredQuestion {
  id: string;
  asker_user_id: string;
  professional_id: string;
  project_title: string;
  /** The two have blocked each other since: nobody is told. */
  blocked: boolean;
}

/** Expires every waiting question whose time is up or whose professional is no longer public. */
export async function expireQuestions(run: SqlRunner, now: Date): Promise<ExpiredQuestion[]> {
  return (await run(
    `WITH due AS (
       SELECT q.id FROM photo_questions q
         JOIN professionals pr ON pr.id = q.professional_id
         JOIN users pu ON pu.id = pr.user_id
        WHERE q.status = 'waiting'
          AND (q.expires_at <= $1::timestamptz OR NOT ${professionalPublicSql('pr', 'pu')})
        ORDER BY q.expires_at LIMIT 500
          FOR UPDATE OF q SKIP LOCKED),
     done AS (
       UPDATE photo_questions q SET status = 'expired', closed_at = $1::timestamptz
         FROM due WHERE q.id = due.id
       RETURNING q.id, q.asker_user_id, q.professional_id, q.portfolio_image_id)
     SELECT d.id, d.asker_user_id, d.professional_id, pp.title AS project_title,
            ${blockedBetweenSql('d.asker_user_id', 'pr.user_id')} AS blocked
       FROM done d
       JOIN professionals pr ON pr.id = d.professional_id
       JOIN portfolio_images pi ON pi.id = d.portfolio_image_id
       JOIN portfolio_projects pp ON pp.id = pi.project_id`,
    [now.toISOString()],
  )) as unknown as ExpiredQuestion[];
}

/**
 * Rewrites the answer figures of every professional with a settled question in the window, and drops
 * the rest. Declined and expired both count as not answered; a waiting question is not judged yet.
 */
export async function recomputeQuestionStats(
  run: SqlRunner,
  limits: Pick<CommunityLimitsSetting, 'rate_window_days'>,
  now: Date,
): Promise<number> {
  const args = [now.toISOString(), limits.rate_window_days];
  const since = `$1::timestamptz - make_interval(days => $2::int)`;
  const rows = await run(
    `INSERT INTO professional_question_stats AS s (professional_id, sample, answered, computed_at)
     SELECT professional_id, count(*)::int, count(*) FILTER (WHERE status = 'answered')::int, $1::timestamptz
       FROM photo_questions
      WHERE status <> 'waiting' AND asked_at > ${since}
      GROUP BY professional_id
     ON CONFLICT (professional_id) DO UPDATE
       SET sample = EXCLUDED.sample, answered = EXCLUDED.answered, computed_at = EXCLUDED.computed_at
     RETURNING professional_id`,
    args,
  );
  await run(
    `DELETE FROM professional_question_stats s
      WHERE NOT EXISTS (SELECT 1 FROM photo_questions q
                         WHERE q.professional_id = s.professional_id AND q.status <> 'waiting'
                           AND q.asked_at > ${since})`,
    args,
  );
  return rows.length;
}

export interface FollowNotice {
  user_id: string;
  project_id: string;
  project_title: string;
  professional_name: string;
  /** Other new homes the same notice stands for. */
  more: number;
  /** Today in India, for the one-a-day key. */
  ist_date: string;
}

/**
 * Members owed a notice about homes published since their last one (and within two days, so a member
 * told this morning hears tomorrow about a home published tonight). Never a second on one day in
 * India, never across a block, and only homes published after the member began to follow.
 */
export async function followNoticesDue(run: SqlRunner, now: Date): Promise<FollowNotice[]> {
  const today = `($1::timestamptz AT TIME ZONE 'Asia/Kolkata')::date`;
  return (await run(
    `WITH fresh AS (
       SELECT f.follower_user_id AS user_id, pp.id AS project_id, pp.title AS project_title,
              pr.display_name AS professional_name,
              row_number() OVER (PARTITION BY f.follower_user_id
                                 ORDER BY pp.published_at DESC, pp.id DESC) AS n,
              count(*) OVER (PARTITION BY f.follower_user_id) AS total
         FROM follows f
         JOIN users me ON me.id = f.follower_user_id AND me.status = 'active'
         JOIN professionals pr ON pr.id = f.target_id
         JOIN users pu ON pu.id = pr.user_id
         JOIN portfolio_projects pp ON pp.professional_id = pr.id
        WHERE f.target_kind = 'professional'
          AND pp.published_at > f.created_at
          AND pp.published_at > $1::timestamptz - interval '48 hours'
          AND pp.published_at <= $1::timestamptz
          AND ${projectPublicSql('pp', 'pr', 'pu')}
          AND ${professionalPublicSql('pr', 'pu')}
          AND ${hasReadyPhotoSql('pp')}
          AND NOT ${blockedBetweenSql('f.follower_user_id', 'pr.user_id')}
          AND NOT EXISTS (
            SELECT 1 FROM notifications n
             WHERE n.user_id = f.follower_user_id AND n.event_code = 'NTF-44'
               AND ((n.created_at AT TIME ZONE 'Asia/Kolkata')::date >= ${today}
                 OR n.created_at >= pp.published_at)))
     SELECT user_id, project_id, project_title, professional_name, (total - 1)::int AS more,
            to_char(${today}, 'YYYY-MM-DD') AS ist_date
       FROM fresh WHERE n = 1`,
    [now.toISOString()],
  )) as unknown as FollowNotice[];
}
