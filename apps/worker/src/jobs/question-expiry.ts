import { COMMUNITY_LIMITS_KEY, CommunityLimitsSetting } from '@tatva/contracts';
import {
  ntf29DedupeKey,
  ntf29QuestionUpdate,
  ntf44DedupeKey,
  ntf44FollowedHome,
} from '@tatva/core';
import {
  communitySwitchOn,
  expireQuestions,
  followNoticesDue,
  recomputeQuestionStats,
} from '@tatva/db';
import type { Sql } from 'postgres';
import { runnerOf } from '../media/portfolio-hook';
import { emitMemberNotice } from '../push/member-notice';

/**
 * PT-09 FR-7 and FR-8: every five minutes, waiting questions whose 72 hours are up, or whose
 * professional is no longer public, expire and the asker is told once in neutral words (nobody is
 * told across a block); then the 90-day answer figures behind the Ask control are rewritten. Does
 * nothing while `mvx_photo_questions` is off. No push, SMS or email: the notice is in the app.
 */
export const QUESTION_EXPIRY_JOB = 'pt09-question-expiry';
export const QUESTION_EXPIRY_PATTERN = '*/5 * * * *';

export async function runQuestionExpiry(
  sql: Sql,
  now = new Date(),
): Promise<{ expired: number; told: number; professionals: number }> {
  return await sql.begin(async (tx) => {
    const run = runnerOf(tx);
    if (!(await communitySwitchOn(run, 'mvx_photo_questions'))) {
      return { expired: 0, told: 0, professionals: 0 };
    }
    const [row] = await tx<{ value: unknown }[]>`
      SELECT value FROM settings WHERE key = ${COMMUNITY_LIMITS_KEY}`;
    const limits = CommunityLimitsSetting.parse(row?.value ?? {});
    const expired = await expireQuestions(run, now);
    let told = 0;
    for (const q of expired) {
      if (q.blocked) continue;
      const wrote = await emitMemberNotice(tx, {
        userId: q.asker_user_id,
        copy: ntf29QuestionUpdate('expired', q.project_title),
        entity: { type: 'photo_question', id: q.id },
        dedupeKey: ntf29DedupeKey(q.id),
      });
      if (wrote) told += 1;
    }
    const professionals = await recomputeQuestionStats(run, limits, now);
    return { expired: expired.length, told, professionals };
  });
}

/**
 * PT-09: a member hears about new homes from the professionals they follow, at most once a day in
 * India however many were published (AC-8). Does nothing while `mvx_community_follows` is off. The
 * notice is in the app only, and the professional never hears that anyone was told.
 */
export const FOLLOW_NOTICE_JOB = 'pt09-follow-notice';

export async function runFollowNotices(sql: Sql, now = new Date()): Promise<{ sent: number }> {
  return await sql.begin(async (tx) => {
    const run = runnerOf(tx);
    if (!(await communitySwitchOn(run, 'mvx_community_follows'))) return { sent: 0 };
    let sent = 0;
    for (const n of await followNoticesDue(run, now)) {
      const wrote = await emitMemberNotice(tx, {
        userId: n.user_id,
        copy: ntf44FollowedHome(n.professional_name, n.project_title, n.more),
        // Not `portfolio_project`: that type is stale for anyone but the project's owner.
        entity: { type: 'home_story', id: n.project_id },
        dedupeKey: ntf44DedupeKey(n.ist_date),
      });
      if (wrote) sent += 1;
    }
    return { sent };
  });
}
