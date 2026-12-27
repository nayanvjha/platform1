import { sql } from 'drizzle-orm';

/**
 * SQL condition: job `jobId` may read plan `p` (a `home_plans p` in the query around it) for its
 * professional. Either the homeowner shares the plan in this job's chat now, or the plan is on the
 * job's own project and the professional is a member of that project. Being on a project shares
 * nothing by itself, and a share that was stopped is stopped here too.
 * A firm's outside job reads its own plans only.
 */
export const jobReadsPlan = (jobId: string) => sql`(
  p.firm_job_id = ${jobId}
  OR EXISTS (SELECT 1 FROM plan_shares s JOIN projects j ON j.conversation_id = s.conversation_id
           WHERE j.id = ${jobId} AND s.plan_id = p.id AND s.kind = 'conversation'
             AND s.revoked_at IS NULL)
  OR EXISTS (SELECT 1 FROM projects j
               JOIN professionals pr ON pr.id = j.professional_id
               JOIN project_members m ON m.project_id = j.home_project_id
                AND m.user_id = pr.user_id AND m.status = 'active'
              WHERE j.id = ${jobId} AND j.home_project_id = p.project_id))`;
