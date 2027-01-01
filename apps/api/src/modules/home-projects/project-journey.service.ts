import { Inject, Injectable } from '@nestjs/common';
import type { JourneyStageKey, ProjectJourney } from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { finishSchedule } from '@tatva/design';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { answersFrom } from '../me/onboarding-homeowner.rules';
import { AiSelectionsService } from '../projects/ai-selections.service';
import { projectAccess, type ProjectHead } from '../projects/project-access';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { NextStepService } from './next-step.service';
import { readRequestBrief } from './project-context.service';
import { journeyStages, type JourneyFacts, type SeatFacts } from './project-journey.rules';
import { RequirementsService } from './requirements.service';

/**
 * INT-07 FR-1, FR-2: `GET /home-projects/:id/journey` and "Not needed" on a stage, behind
 * `features.mvx_brain_panel` (404 while off). Access is `projectAccess`; a stranger gets 404.
 * Quotes and jobs are read through the reader's own seat, so a family member never learns that a
 * quote exists; a viewer or commenter gets counts and no links; a professional gets their own quote
 * and job only.
 */
@Injectable()
export class ProjectJourneyService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly features: FeatureFlagsService,
    private readonly requirements: RequirementsService,
    private readonly nextStep: NextStepService,
    private readonly selections: AiSelectionsService,
  ) {}

  private async head(actor: UserActor, id: string, need: 'view' | 'edit'): Promise<ProjectHead> {
    if (!(await this.features.isOn('mvx_brain_panel'))) throw new ApiError('FEATURE_OFF');
    const head = await projectAccess(this.handle.db, actor.userId, id, need);
    // A professional may edit assets, but "Not needed" is the family's word.
    if (need === 'edit' && head.role === 'professional') throw new ApiError('PROJECT_NOT_FOUND');
    return head;
  }

  async read(actor: UserActor, id: string): Promise<ProjectJourney> {
    return this.build(actor, await this.head(actor, id, 'view'));
  }

  async skip(actor: UserActor, id: string, key: JourneyStageKey): Promise<ProjectJourney> {
    const head = await this.head(actor, id, 'edit');
    await this.handle.db.execute(sql`
      INSERT INTO home_project_stage_skips (home_project_id, stage_key, user_id)
      VALUES (${id}, ${key}, ${actor.userId})
      ON CONFLICT (home_project_id, stage_key) DO NOTHING`);
    return this.build(actor, head);
  }

  async unskip(actor: UserActor, id: string, key: JourneyStageKey): Promise<ProjectJourney> {
    const head = await this.head(actor, id, 'edit');
    await this.handle.db.execute(sql`
      DELETE FROM home_project_stage_skips WHERE home_project_id = ${id} AND stage_key = ${key}`);
    return this.build(actor, head);
  }

  private async build(actor: UserActor, head: ProjectHead): Promise<ProjectJourney> {
    const edits = head.role === 'owner' || head.role === 'editor';
    const [facts, next] = await Promise.all([
      this.facts(actor, head),
      edits ? this.nextStep.choose(actor, head.id, head.role) : null,
    ]);
    return {
      project_id: head.id,
      stages: journeyStages(facts, head.role),
      next_step: next,
      can_skip: edits,
    };
  }

  private async facts(actor: UserActor, head: ProjectHead): Promise<JourneyFacts> {
    const id = head.id;
    const [record, plansOn, chosen] = await Promise.all([
      this.features.isOn('project_management'),
      this.features.isOn('plan_generation'),
      this.selections.chosenRooms(id),
    ]);
    // A design approved and also chosen for a room is one choice, not two.
    const chosenVersions = (chosen ?? []).flatMap((c) => c.redesign_version_id ?? []);
    const [[r], state] = await Promise.all([
      this.handle.db.execute(sql`
        WITH seat AS (
          SELECT j.id, j.status, j.updated_at, j.accepted_estimate_version,
                 EXISTS (SELECT 1 FROM project_estimates e
                          WHERE e.project_id = j.id AND e.status <> 'draft') AS received,
                 j.status = 'proposed' AND EXISTS (SELECT 1 FROM project_estimates e
                          WHERE e.project_id = j.id AND e.status = 'sent') AS waiting
            FROM projects j
           WHERE j.home_project_id = ${id} AND j.status <> 'cancelled'
             AND (j.homeowner_user_id = ${actor.userId}
                  OR EXISTS (SELECT 1 FROM professionals pr
                              WHERE pr.id = j.professional_id AND pr.user_id = ${actor.userId}))),
        started AS (
          SELECT id, status FROM seat WHERE status IN ('active', 'handover', 'closed')
           ORDER BY (status = 'closed'), updated_at DESC, id DESC LIMIT 1),
        live AS (SELECT * FROM project_assets WHERE project_id = ${id} AND deleted_at IS NULL)
        SELECT
          (SELECT count(*) FROM live
            WHERE kind IN ('file', 'library_asset', 'product', 'board'))::int AS saves,
          (SELECT count(*) FROM live WHERE kind = 'board')::int AS boards,
          (SELECT count(*) FROM live
            WHERE kind IN ('studio_design', 'redesign_version', 'ai_output'))::int AS concepts,
          (SELECT count(*) FROM design_projects d
            WHERE d.home_project_id = ${id} AND d.deleted_at IS NULL
              AND d.approved_redesign_version_id IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM redesign_versions v
                               WHERE v.project_id = d.id
                                 AND v.id::text IN (SELECT jsonb_array_elements_text(
                                       ${JSON.stringify(chosenVersions)}::jsonb))))::int AS approved,
          (SELECT count(*) FROM home_plans h
            WHERE h.project_id = ${id} AND h.deleted_at IS NULL)::int AS plans,
          (SELECT count(*) FROM project_shortlist s WHERE s.home_project_id = ${id})::int AS shortlist,
          (SELECT count(*) FROM conversations c
            WHERE c.homeowner_user_id = ${actor.userId}
              AND (EXISTS (SELECT 1 FROM enquiry_project_shares es
                            WHERE es.conversation_id = c.id AND es.project_id = ${id})
                   OR EXISTS (SELECT 1 FROM consultation_requests cr
                               WHERE cr.conversation_id = c.id AND cr.home_project_id = ${id})))::int
            AS enquiries,
          (SELECT count(*) FROM projects j
            WHERE j.home_project_id = ${id} AND j.status <> 'cancelled')::int AS jobs,
          (SELECT count(*) FROM seat)::int AS seats,
          (SELECT count(*) FROM seat WHERE received)::int AS received,
          (SELECT count(*) FROM seat WHERE accepted_estimate_version IS NOT NULL)::int AS accepted,
          (SELECT bool_or(waiting) FROM seat) AS waiting,
          (SELECT id FROM seat WHERE received
            ORDER BY waiting DESC, updated_at DESC, id DESC LIMIT 1) AS quote_job,
          (SELECT id FROM started) AS started_job,
          (SELECT status = 'closed' FROM started) AS closed,
          (SELECT count(*) FROM project_milestones m, started
            WHERE m.project_id = started.id AND m.status <> 'withdrawn')::int AS milestones,
          (SELECT count(*) FROM project_milestones m, started
            WHERE m.project_id = started.id AND m.status = 'confirmed')::int AS confirmed,
          (SELECT request_brief FROM home_projects WHERE id = ${id}) AS request_brief,
          (SELECT coalesce(string_agg(stage_key, ','), '') FROM home_project_stage_skips
            WHERE home_project_id = ${id}) AS skips`) as unknown as Promise<
        {
          saves: number;
          boards: number;
          concepts: number;
          approved: number;
          plans: number;
          shortlist: number;
          enquiries: number;
          jobs: number;
          seats: number;
          received: number;
          accepted: number;
          waiting: boolean | null;
          quote_job: string | null;
          started_job: string | null;
          closed: boolean | null;
          milestones: number;
          confirmed: number;
          request_brief: unknown;
          skips: string;
        }[]
      >,
      this.requirements.load(this.handle.db, id, null),
    ]);
    const kept = readRequestBrief(r!.request_brief);
    const told = answersFrom(r!.request_brief);
    const req = state.req;
    const plan = plansOn ? state.plan : null;
    const schedule = plan
      ? finishSchedule(plan.scene, {
          generated_at: new Date().toISOString(),
          plan_id: plan.id,
          version: plan.version,
          scaleGate: await this.features.isOn('mvx_plan_scale_gate'),
        })
      : null;
    // The owner holds the homeowner's seat even before a first job, so they see both stages.
    const seated = record && (head.role === 'owner' || r!.seats > 0);
    const seat: SeatFacts | null = seated
      ? {
          received: r!.received,
          accepted: r!.accepted,
          quoteJobId: r!.quote_job,
          startedJobId: r!.started_job,
          closed: r!.closed === true,
          waiting: r!.waiting === true,
          milestones: r!.milestones,
          confirmed: r!.confirmed,
        }
      : null;
    return {
      projectId: id,
      saves: r!.saves,
      boards: r!.boards,
      brief: {
        rooms: told.room !== null || (req?.bedrooms ?? null) !== null,
        budget: kept?.budget_band !== undefined || (req !== null && req.budget !== 'unknown'),
        place: Boolean(req?.city || kept?.pincode || told.city),
      },
      concepts: r!.concepts,
      chosenConcepts: (chosen?.length ?? 0) + r!.approved,
      plans: plansOn ? r!.plans : 0,
      planId: plan?.id ?? null,
      rooms: schedule
        ? {
            total: schedule.rooms.length,
            unsized: schedule.rooms.filter((x) => x.status !== 'measured').length,
          }
        : null,
      shortlist: r!.shortlist,
      enquiries: head.role === 'owner' ? r!.enquiries : null,
      jobs: record ? r!.jobs : 0,
      seat,
      skipped: new Set(r!.skips.split(',').filter(Boolean) as JourneyStageKey[]),
    };
  }
}
