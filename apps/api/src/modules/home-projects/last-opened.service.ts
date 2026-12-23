import { Inject, Injectable } from '@nestjs/common';
import type { LastOpened, SetLastOpened } from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { projectAccess, viewableProjects } from '../projects/project-access';
import { FeatureFlagsService } from '../settings/feature-flags.service';

/**
 * INT-08 FR-3: the Project or Job each member opened last (migration 0403), so Home continues there.
 * The account is always the signed-in one. What is remembered is checked again on every read, so a
 * member who was removed, or whose Project was archived or deleted, is never sent back to it.
 */
@Injectable()
export class LastOpenedService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly features: FeatureFlagsService,
  ) {}

  private async assertOn(): Promise<void> {
    if (!(await this.features.isOn('mvx_journey_notices'))) throw new ApiError('FEATURE_OFF');
  }

  async get(userId: string): Promise<LastOpened> {
    await this.assertOn();
    const [row] = (await this.handle.db.execute(sql`
      SELECT hp.id AS project_id, hp.name, j.id AS job_id
        FROM member_last_opened l
        JOIN home_projects hp ON hp.id = l.home_project_id AND hp.archived_at IS NULL
        LEFT JOIN projects j
          ON j.id = l.job_id AND j.homeowner_user_id = l.user_id AND j.home_project_id = hp.id
         AND j.status NOT IN ('closed', 'cancelled')
       WHERE l.user_id = ${userId} AND hp.id IN (${viewableProjects(userId)})`)) as unknown as NonNullable<
      LastOpened['last']
    >[];
    return { last: row ? { ...row } : null };
  }

  async put(userId: string, body: SetLastOpened): Promise<void> {
    await this.assertOn();
    const projectId = body.kind === 'project' ? body.id : await this.projectOf(userId, body.id);
    await projectAccess(this.handle.db, userId, projectId, 'view');
    const jobId = body.kind === 'job' ? body.id : null;
    await this.handle.db.execute(sql`
      INSERT INTO member_last_opened (user_id, home_project_id, job_id)
      VALUES (${userId}, ${projectId}, ${jobId})
      ON CONFLICT (user_id) DO UPDATE SET
        home_project_id = EXCLUDED.home_project_id, job_id = EXCLUDED.job_id, opened_at = now()`);
  }

  /** The homeowner's own Job, on a Project. A professional continues from their own jobs list. */
  private async projectOf(userId: string, jobId: string): Promise<string> {
    const [job] = (await this.handle.db.execute(sql`
      SELECT home_project_id AS id FROM projects
       WHERE id = ${jobId} AND homeowner_user_id = ${userId}
         AND home_project_id IS NOT NULL`)) as unknown as { id: string }[];
    if (!job) throw new ApiError('PROJECT_NOT_FOUND');
    return job.id;
  }
}
