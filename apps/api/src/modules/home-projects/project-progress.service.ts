import { Inject, Injectable } from '@nestjs/common';
import type { ProjectProgress } from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { projectAccess } from '../projects/project-access';
import { FeatureFlagsService } from '../settings/feature-flags.service';

/**
 * SMC-26 (S-17): the counts behind the home journey card, read on each request from the records
 * themselves in one statement. Any member reads them (need `view`); anyone else gets 404, as for a
 * project that does not exist. Each count follows the list it links to:
 * - designs, boards, canvases: the project's assets (`GET /home-projects/:id/assets`).
 * - plans: the project's live plans, while the Plan Studio is on.
 * - estimates: sent ones only, on linked jobs where the caller is the homeowner or the
 *   professional (the rule of the job's own page), while `features.project_record` is on. A member
 *   with no seat on a job gets null, not a number they cannot open.
 * - quotations: null until a quotation screen for a home project exists.
 * - approvals: the rows `GET /home-projects/:id/approvals` lists.
 */
@Injectable()
export class ProjectProgressService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly features: FeatureFlagsService,
  ) {}

  async read(actor: UserActor, id: string): Promise<ProjectProgress> {
    const [on, plans, record] = await Promise.all([
      this.features.isOn('smc_journey'),
      this.features.isOn('plan_generation'),
      this.features.isOn('project_management'),
    ]);
    if (!on) throw new ApiError('FEATURE_OFF');
    const head = await projectAccess(this.handle.db, actor.userId, id, 'view');
    const [r] = (await this.handle.db.execute(sql`
      WITH seat AS (
        SELECT j.id, j.updated_at,
               (SELECT count(*) FROM project_estimates e
                 WHERE e.project_id = j.id AND e.status <> 'draft')::int AS sent
          FROM projects j
         WHERE j.home_project_id = ${id}
           AND (j.homeowner_user_id = ${actor.userId}
                OR EXISTS (SELECT 1 FROM professionals pr
                            WHERE pr.id = j.professional_id AND pr.user_id = ${actor.userId})))
      SELECT
        (SELECT count(*) FROM project_assets a
          WHERE a.project_id = ${id} AND a.deleted_at IS NULL AND a.kind IN ('studio_design', 'library_asset'))::int AS designs,
        (SELECT count(*) FROM project_assets a
          WHERE a.project_id = ${id} AND a.deleted_at IS NULL AND a.kind = 'board')::int AS boards,
        (SELECT count(*) FROM project_assets a
          WHERE a.project_id = ${id} AND a.deleted_at IS NULL AND a.kind = 'canvas_document')::int AS canvases,
        (SELECT count(*) FROM home_plans h
          WHERE h.project_id = ${id} AND h.deleted_at IS NULL)::int AS plans,
        (SELECT h.id FROM home_plans h
          WHERE h.project_id = ${id} AND h.deleted_at IS NULL
          ORDER BY h.updated_at DESC, h.id DESC LIMIT 1) AS plan_id,
        (SELECT count(*) FROM seat)::int AS seats,
        (SELECT count(*) FROM seat WHERE sent > 0)::int AS estimates,
        (SELECT id FROM seat WHERE sent > 0 ORDER BY updated_at DESC, id DESC LIMIT 1) AS job_id,
        (SELECT count(*) FROM approvals a WHERE a.home_project_id = ${id})::int AS approvals`)) as unknown as {
      designs: number;
      boards: number;
      canvases: number;
      plans: number;
      plan_id: string | null;
      seats: number;
      estimates: number;
      job_id: string | null;
      approvals: number;
    }[];
    const estimates = record && (head.role === 'owner' || r!.seats > 0);
    return {
      project_id: id,
      designs: r!.designs,
      boards: r!.boards,
      canvases: r!.canvases,
      plans: plans ? r!.plans : null,
      estimates: estimates ? r!.estimates : null,
      quotations: null,
      approvals: r!.approvals,
      plan_id: plans ? r!.plan_id : null,
      job_id: estimates ? r!.job_id : null,
    };
  }
}
