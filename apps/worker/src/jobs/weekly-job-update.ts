import type { SqlRunner } from '@tatva/db';
import type { Sql } from 'postgres';
import { runnerOf } from '../media/portfolio-hook';

/**
 * INT-06 FR-7: every Monday at 09:00 in India, one line in the activity of each running job, counted
 * from its milestones and issues ("2 of 6 milestones confirmed; 1 issue open"). No model, no message
 * and no notification. Does nothing while `mvx_job_start` is off.
 */
export const WEEKLY_JOB_UPDATE_JOB = 'int06-weekly-job-update';
/** 03:30 UTC on Mondays is 09:00 in India. */
export const WEEKLY_JOB_UPDATE_PATTERN = '30 3 * * 1';

export async function jobStartSwitchOn(run: SqlRunner): Promise<boolean> {
  const [row] = await run(
    `SELECT coalesce((SELECT (value->>'enabled')::boolean FROM settings
                       WHERE key = 'features.mvx_job_start'), false) AS enabled`,
    [],
  );
  return row?.enabled === true;
}

/** `now` is for tests. The unique index keeps one line per job per ISO week however often it runs. */
export async function runWeeklyJobUpdates(
  sql: Sql,
  now: Date = new Date(),
): Promise<{ written: number }> {
  return await sql.begin(async (tx) => {
    if (!(await jobStartSwitchOn(runnerOf(tx)))) return { written: 0 };
    const rows = await tx`
      INSERT INTO project_events (project_id, kind, actor_user_id, payload)
      SELECT p.id, 'project_updated', NULL,
             jsonb_build_object(
               'change', 'weekly_update',
               'week', to_char(${now.toISOString()}::timestamptz AT TIME ZONE 'Asia/Kolkata', 'IYYY-"W"IW'),
               'confirmed', (SELECT count(*) FROM project_milestones m
                              WHERE m.project_id = p.id AND m.status = 'confirmed'),
               'milestones', (SELECT count(*) FROM project_milestones m
                               WHERE m.project_id = p.id AND m.status <> 'withdrawn'),
               'open_issues', (SELECT count(*) FROM project_issues i
                                WHERE i.project_id = p.id AND i.status <> 'accepted'))
        FROM projects p
       WHERE p.status = 'active' AND p.kind = 'marketplace'
      ON CONFLICT (project_id, (payload->>'week')) WHERE payload->>'change' = 'weekly_update'
      DO NOTHING
      RETURNING id`;
    return { written: rows.length };
  });
}
