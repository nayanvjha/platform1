import { Inject, Injectable } from '@nestjs/common';
import {
  HOME_NEXT_STEP_DISMISS_HOURS,
  type DismissHomeNextStep,
  type HomeNextStepResponse,
  type ProjectCardList,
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

const NONE: ReadonlySet<string> = new Set();
/** At least one id: the callers ask for a project they already hold. */
const list = (ids: readonly string[]) =>
  sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );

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
    const facts = (await this.facts(actor, [{ id, role }])).get(id);
    if (!facts) throw new ApiError('PROJECT_NOT_FOUND');
    return chooseNextStep(facts, (await this.hidden(actor, [id])).get(id) ?? NONE);
  }

  /**
   * UX-07 section 6: the rooms and the next step of every project the caller can view, in three
   * reads however many there are. Open invitations are not projects yet, so they are not here.
   */
  async cards(actor: UserActor): Promise<ProjectCardList> {
    if (!(await this.features.isOn('project_spine'))) throw new ApiError('FEATURE_OFF');
    const heads = (await this.handle.db.execute(sql`
      SELECT hp.id,
             CASE WHEN hp.owner_user_id = ${actor.userId} THEN 'owner' ELSE m.role END AS role,
             (SELECT CASE WHEN jsonb_typeof(v.scene->'rooms') = 'array'
                          THEN jsonb_array_length(v.scene->'rooms') END
                FROM home_plans p
                JOIN home_plan_versions v ON v.plan_id = p.id AND v.version = p.current_version
               WHERE p.project_id = hp.id AND p.deleted_at IS NULL
               ORDER BY p.updated_at DESC, p.id LIMIT 1) AS rooms
        FROM home_projects hp
        LEFT JOIN project_members m
          ON m.project_id = hp.id AND m.user_id = ${actor.userId} AND m.status = 'active'
       WHERE hp.deleted_at IS NULL AND hp.archived_at IS NULL
         AND (hp.owner_user_id = ${actor.userId} OR m.id IS NOT NULL)
       ORDER BY hp.last_activity_at DESC, hp.id DESC
       LIMIT 100`)) as unknown as { id: string; role: ProjectRole; rooms: number | null }[];
    const acting = heads.filter((h) => h.role === 'owner' || h.role === 'editor');
    const on = acting.length > 0 && (await this.features.isOn('mvx_home_next_step'));
    const [facts, hidden] = on
      ? await Promise.all([
          this.facts(actor, acting),
          this.hidden(
            actor,
            acting.map((h) => h.id),
          ),
        ])
      : [new Map<string, NextStepFacts>(), new Map<string, Set<string>>()];
    return {
      data: heads.map((h) => {
        const f = facts.get(h.id);
        const step = f ? chooseNextStep(f, hidden.get(h.id) ?? NONE) : null;
        return {
          id: h.id,
          rooms: h.rooms === null ? null : Number(h.rooms),
          next: step ? { id: step.id, title: step.title } : null,
        };
      }),
    };
  }

  private async hidden(actor: UserActor, ids: string[]): Promise<Map<string, Set<string>>> {
    const rows = (await this.handle.db.execute(sql`
      SELECT home_project_id AS id, step_id FROM home_project_step_dismissals
       WHERE home_project_id IN (${list(ids)}) AND user_id = ${actor.userId}
         AND until > now()`)) as unknown as { id: string; step_id: string }[];
    const out = new Map<string, Set<string>>();
    for (const r of rows) out.set(r.id, (out.get(r.id) ?? new Set()).add(r.step_id));
    return out;
  }

  /** The facts of each project that still exists, each with the caller's role on it. */
  private async facts(
    actor: UserActor,
    of: readonly { id: string; role: ProjectRole }[],
  ): Promise<Map<string, NextStepFacts>> {
    const rows = (await this.handle.db.execute(sql`
      SELECT hp.id,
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
      WHERE hp.id IN (${list(of.map((p) => p.id))}) AND hp.deleted_at IS NULL`)) as unknown as {
      id: string;
      has_brief: boolean;
      request_brief: unknown;
      saves: number;
      concepts: number;
      jobs: number;
      started_job: string | null;
      quote_job: string | null;
    }[];
    const roles = new Map(of.map((p) => [p.id, p.role]));
    return new Map(
      rows.map((r) => {
        // The room and budget kept from a consultation count too, but only the owner and editors may
        // learn of them (the rule of `project-context.service.ts`).
        const role = roles.get(r.id);
        const kept =
          role === 'owner' || role === 'editor' ? readRequestBrief(r.request_brief) : null;
        return [
          r.id,
          {
            projectId: r.id,
            hasBrief: r.has_brief || (!!kept?.room_focus && !!kept.budget_band),
            saves: r.saves,
            hasConcept: r.concepts > 0,
            jobs: r.jobs,
            startedJobId: r.started_job,
            quoteJobId: r.quote_job,
          },
        ];
      }),
    );
  }
}
