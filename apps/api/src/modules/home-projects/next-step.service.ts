import { Inject, Injectable } from '@nestjs/common';
import {
  HOME_NEXT_STEP_DISMISS_HOURS,
  type DismissHomeNextStep,
  type HomeNextStepResponse,
  type ProjectRole,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { projectAccess } from '../projects/project-access';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { readRequestBrief } from './project-context.service';
import { chooseNextStep, type NextStepFacts } from './next-step.rules';

/**
 * UX-04: `GET /home-projects/:id/next-step` and `POST .../next-step/dismiss`, behind
 * `features.mvx_home_next_step` (404 while off). Any member who can view the project reads the
 * step; a stranger gets 404 as for a project that does not exist. Facts about jobs are the
 * caller's own as the homeowner, so a viewer never learns that a quote exists. Dismissals are
 * private to the member.
 */
@Injectable()
export class NextStepService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly features: FeatureFlagsService,
  ) {}

  async read(actor: UserActor, id: string): Promise<HomeNextStepResponse> {
    if (!(await this.features.isOn('mvx_home_next_step'))) throw new ApiError('FEATURE_OFF');
    const { role } = await projectAccess(this.handle.db, actor.userId, id, 'view');
    return { step: await this.choose(actor, id, role) };
  }

  async dismiss(
    actor: UserActor,
    id: string,
    body: DismissHomeNextStep,
  ): Promise<HomeNextStepResponse> {
    if (!(await this.features.isOn('mvx_home_next_step'))) throw new ApiError('FEATURE_OFF');
    const { role } = await projectAccess(this.handle.db, actor.userId, id, 'view');
    await this.handle.db.execute(sql`
      INSERT INTO home_project_step_dismissals (home_project_id, user_id, step_id, until)
      VALUES (${id}, ${actor.userId}, ${body.step_id},
              now() + make_interval(hours => ${HOME_NEXT_STEP_DISMISS_HOURS}))
      ON CONFLICT (home_project_id, user_id, step_id)
      DO UPDATE SET until = EXCLUDED.until`);
    return { step: await this.choose(actor, id, role) };
  }

  /** The card's step for a reader already let in (INT-07 shows the same one on the journey). */
  async choose(
    actor: UserActor,
    id: string,
    role: ProjectRole,
  ): Promise<HomeNextStepResponse['step']> {
    return chooseNextStep(await this.facts(actor, id, role), await this.hidden(actor, id));
  }

  private async hidden(actor: UserActor, id: string): Promise<Set<string>> {
    const rows = (await this.handle.db.execute(sql`
      SELECT step_id FROM home_project_step_dismissals
       WHERE home_project_id = ${id} AND user_id = ${actor.userId} AND until > now()`)) as unknown as {
      step_id: string;
    }[];
    return new Set(rows.map((r) => r.step_id));
  }

  private async facts(actor: UserActor, id: string, role: ProjectRole): Promise<NextStepFacts> {
    const [r] = (await this.handle.db.execute(sql`
      SELECT
        (hp.brief IS NOT NULL OR hp.requirements IS NOT NULL) AS has_brief,
        hp.request_brief,
        (SELECT count(*) FROM project_assets a
          WHERE a.project_id = hp.id AND a.deleted_at IS NULL
            AND a.kind IN ('file', 'library_asset', 'product', 'board'))::int AS saves,
        (SELECT count(*) FROM project_assets a
          WHERE a.project_id = hp.id AND a.deleted_at IS NULL
            AND a.kind IN ('studio_design', 'redesign_version', 'ai_output', 'design_version'))::int AS concepts,
        (SELECT count(*) FROM projects j
          WHERE j.home_project_id = hp.id AND j.homeowner_user_id = ${actor.userId}
            AND j.status <> 'cancelled')::int AS jobs,
        (SELECT j.id FROM projects j
          WHERE j.home_project_id = hp.id AND j.homeowner_user_id = ${actor.userId}
            AND j.status IN ('active', 'handover')
          ORDER BY j.updated_at DESC, j.id DESC LIMIT 1) AS started_job,
        (SELECT j.id FROM projects j
           JOIN project_estimates e ON e.project_id = j.id
          WHERE j.home_project_id = hp.id AND j.homeowner_user_id = ${actor.userId}
            AND j.status = 'proposed' AND e.status = 'sent'
          ORDER BY e.sent_at DESC NULLS LAST, j.id DESC LIMIT 1) AS quote_job
      FROM home_projects hp
      WHERE hp.id = ${id} AND hp.deleted_at IS NULL`)) as unknown as {
      has_brief: boolean;
      request_brief: unknown;
      saves: number;
      concepts: number;
      jobs: number;
      started_job: string | null;
      quote_job: string | null;
    }[];
    if (!r) throw new ApiError('PROJECT_NOT_FOUND');
    // The room and budget kept from a consultation count too, but only the owner and editors may
    // learn of them (the rule of `project-context.service.ts`).
    const kept = role === 'owner' || role === 'editor' ? readRequestBrief(r.request_brief) : null;
    return {
      projectId: id,
      hasBrief: r.has_brief || (!!kept?.room_focus && !!kept.budget_band),
      saves: r.saves,
      hasConcept: r.concepts > 0,
      jobs: r.jobs,
      startedJobId: r.started_job,
      quoteJobId: r.quote_job,
    };
  }
}
