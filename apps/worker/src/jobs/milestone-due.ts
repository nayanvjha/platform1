import { ntf27DedupeKey, ntf27MilestoneDue } from '@tatva/core';
import { journeyNoticesOn } from '@tatva/db';
import type { Sql } from 'postgres';
import { runnerOf } from '../media/portfolio-hook';
import { emitMemberNotice } from '../push/member-notice';

/**
 * INT-08 FR-5: every day at 09:00 in India, both sides of an active job hear about each milestone due
 * in two days that is not already submitted, confirmed or withdrawn. Once per milestone and date
 * however often it runs. Does nothing while `mvx_journey_notices` is off, and nothing across a block.
 */
export const MILESTONE_DUE_JOB = 'int08-milestone-due';
/** 03:30 UTC is 09:00 in India. */
export const MILESTONE_DUE_PATTERN = '30 3 * * *';

export async function runMilestoneDue(sql: Sql, now: Date = new Date()): Promise<{ sent: number }> {
  return await sql.begin(async (tx) => {
    if (!(await journeyNoticesOn(runnerOf(tx)))) return { sent: 0 };
    const rows = await tx<
      {
        id: string;
        title: string;
        due: string;
        project_id: string;
        project: string;
        users: string[];
      }[]
    >`
      SELECT m.id, m.title, to_char(m.due_date, 'YYYY-MM-DD') AS due, p.id AS project_id,
             p.title AS project, ARRAY[p.homeowner_user_id, pr.user_id] AS users
        FROM project_milestones m
        JOIN projects p ON p.id = m.project_id AND p.status = 'active'
        JOIN professionals pr ON pr.id = p.professional_id
       WHERE m.status IN ('planned', 'in_progress')
         AND m.due_date = (${now.toISOString()}::timestamptz AT TIME ZONE 'Asia/Kolkata')::date + 2
         AND NOT EXISTS (SELECT 1 FROM blocks b
                          WHERE (b.blocker_user_id = p.homeowner_user_id AND b.blocked_user_id = pr.user_id)
                             OR (b.blocker_user_id = pr.user_id AND b.blocked_user_id = p.homeowner_user_id))
       ORDER BY m.project_id, m.seq`;
    let sent = 0;
    for (const m of rows) {
      for (const userId of m.users) {
        if (!userId) continue;
        const wrote = await emitMemberNotice(tx, {
          userId,
          copy: ntf27MilestoneDue(m.title, m.project, m.project_id, m.id),
          entity: { type: 'project', id: m.project_id },
          dedupeKey: ntf27DedupeKey(m.id, m.due),
        });
        if (wrote) sent += 1;
      }
    }
    return { sent };
  });
}
