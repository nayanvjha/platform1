import { Inject, Injectable } from '@nestjs/common';
import {
  HONESTY_LABELS,
  PlanBrief,
  type Approval,
  type BrainAttention,
  type BrainDecision,
  type BrainEvidence,
  type BrainFact,
  type BrainRequirement,
  type BrainRoom,
  type BrainSource,
  type HomeProjectJob,
  type HomeRequirements,
  type MeasurementState,
  type PlanScene,
  type ProjectBrain,
  type ProjectRole,
  type RequirementConfirmation,
  type RequirementField,
  type RequirementRow,
} from '@tatva/contracts';
import {
  areaAbout,
  BUDGET_CHOICE_LABEL,
  budgetChoiceOf,
  finishSchedule,
  roomSize,
  simpleUnits,
  stateOfSource,
} from '@tatva/design';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { DB } from '../../infra/infra.module';
import { ApprovalsService } from '../projects/approvals.service';
import { AiSelectionsService, type ChosenRoom } from '../projects/ai-selections.service';
import { projectAccess } from '../projects/project-access';
import { ProjectJobsService } from '../projects/project-jobs.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { HomeProjectsService } from './home-projects.service';
import { RequirementsService } from './requirements.service';

/** Everything one Brain read gathered, before it is put into words. */
export interface BrainInput {
  project: { id: string; name: string };
  brief: PlanBrief | null;
  requirements: HomeRequirements | null;
  confirmations: RequirementConfirmation[];
  rows: RequirementRow[];
  plan: { id: string; title: string; version: number; scene: PlanScene } | null;
  /** Null: the approvals record was not read (`features.project_spine` off). */
  approvals: Approval[] | null;
  /** Null: the jobs were not read (`features.project_spine` off). */
  jobs: HomeProjectJob[] | null;
  /**
   * The caller's own approved "remember this" decisions from workspace chats linked to the
   * project (AI3-06). Null: not read (`features.ai_workspace` or `features.ai_project_chat` off).
   */
  remembered: { id: string; text: string; at: string }[] | null;
  /** INT-02: the picture chosen per room. Absent or null: switched off, or not the household's reader. */
  chosen?: ChosenRoom[] | null;
  generatedAt: string;
  /** PS-02 (`mvx_plan_scale_gate`): a room on a level never scaled has no size. */
  scaleGate?: boolean;
}

const cap = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n - 3)}...` : s);
const MEASUREMENT_RANK: Record<MeasurementState, number> = {
  estimated: 0,
  calibrated: 1,
  site_verified: 2,
};
const SURFACE_WORD = { floor: 'Floor', wall: 'Walls', ceiling: 'Ceiling' } as const;
const FACING_WORD = { north: 'North', east: 'East', south: 'South', west: 'West' } as const;
const VASTU_WORD = {
  follow: 'Follow Vastu',
  practical: 'Follow Vastu where practical',
  off: 'Vastu not needed',
} as const;
const AREA_UNIT_WORD = { sq_ft: 'sq ft', sq_yd: 'sq yd', sq_m: 'sq m', gaj: 'gaj' } as const;

/** A requirement value the person said or answered is project-provided; one Tatva filled is inferred. */
function evidenceOf(req: HomeRequirements | null, field: RequirementField): BrainEvidence {
  if (!req) return 'project_provided';
  return req.sources[field]?.kind === 'assumed' ? 'inferred' : 'project_provided';
}

export const dayOf = (at: string) =>
  new Date(at).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

/**
 * INT-02 FR-6: one line for the picture chosen for each room. The picture is generated, so the line
 * says so, and it is never called approved.
 */
export const chosenFacts = (chosen: readonly ChosenRoom[] | null | undefined): BrainFact[] =>
  (chosen ?? []).slice(0, 30).map((c) => ({
    key: `ai_selection:${c.id}`,
    text: cap(`${c.room_name}: Tatva AI concept chosen, ${dayOf(c.at)}`),
    detail: cap(`${c.title}. ${HONESTY_LABELS.ai_concept.text}`),
    evidence: 'generated',
  }));

/** "Budget and constraints": the brief values that bound the design, then accepted estimates. */
export function constraintsOf(
  input: Pick<BrainInput, 'requirements' | 'brief' | 'jobs'>,
): BrainFact[] {
  const out: BrainFact[] = [];
  const req = input.requirements;
  const brief = input.brief;
  const units = req ? simpleUnits(req.units) : 'imperial';
  const add = (key: string, text: string, evidence: BrainEvidence) =>
    out.push({ key, text: cap(text), detail: null, evidence });
  const budget = req?.budget ?? brief?.budget ?? 'unknown';
  if (budget !== 'unknown')
    add(
      'budget',
      `Budget: ${BUDGET_CHOICE_LABEL[budgetChoiceOf(budget)]}`,
      evidenceOf(req, 'budget'),
    );
  const plot = req
    ? req.plot
    : brief
      ? { width_mm: brief.plot_width_mm, depth_mm: brief.plot_depth_mm }
      : null;
  if (plot)
    add('plot', `Plot: ${roomSize(plot.width_mm, plot.depth_mm, units)}`, evidenceOf(req, 'plot'));
  if (req?.plot_area)
    add(
      'plot_area',
      `Plot area: ${req.plot_area.value} ${AREA_UNIT_WORD[req.plot_area.unit]}`,
      evidenceOf(req, 'plot_area'),
    );
  const facing = req ? req.facing : (brief?.facing ?? null);
  if (facing) add('facing', `Facing: ${FACING_WORD[facing]}`, evidenceOf(req, 'facing'));
  const floors = req ? (req.floors?.count ?? null) : (brief?.floors?.length ?? null);
  if (floors) add('floors', `${floors} floor${floors === 1 ? '' : 's'}`, evidenceOf(req, 'floors'));
  const parking = req ? req.parking_cars : (brief?.parking_cars ?? null);
  if (parking !== null && parking !== undefined)
    add(
      'parking_cars',
      parking === 0 ? 'No car parking' : `Parking for ${parking} car${parking === 1 ? '' : 's'}`,
      evidenceOf(req, 'parking_cars'),
    );
  const vastu = req ? req.vastu_mode : brief ? (brief.vastu ? 'follow' : 'off') : 'unknown';
  if (vastu !== 'unknown') add('vastu', VASTU_WORD[vastu], evidenceOf(req, 'vastu_mode'));
  if (req?.city) add('city', `City: ${req.city}`, evidenceOf(req, 'city'));
  for (const j of input.jobs ?? []) {
    if (j.accepted_estimate_version === null) continue;
    out.push({
      key: `estimate:${j.id}`,
      text: `Quote version ${j.accepted_estimate_version} accepted`,
      detail: cap(`${j.professional_name ?? 'Professional'}. ${j.title}`),
      evidence: 'project_provided',
    });
  }
  return out;
}

/**
 * P2.3: the Project Brain in words, from records already read. Pure, so the API unit test runs it
 * without a database. Every requirement status is the plan check's own (`evaluateRequirements`),
 * every area comes from `surfaceAreas` through the finish schedule, and every size carries the
 * weakest measurement state of the walls round it (`stateOfSource`). Nothing is invented: a
 * section with no source is an empty list.
 */
export function buildBrain(input: BrainInput): ProjectBrain {
  const attention: BrainAttention[] = [];
  const asked: BrainRequirement[] = input.rows.map((r) => ({
    key: r.key,
    text: cap(r.label),
    detail: r.reason ? cap(r.reason) : null,
    evidence: r.assumed ? 'inferred' : 'project_provided',
    status: r.status,
  }));
  // Rule 3 of the Brain: a conflict is shown first, for a person to resolve.
  for (const status of ['conflict', 'open'] as const)
    for (const r of input.rows.filter((x) => x.status === status))
      attention.push({
        key: `requirement:${r.key}`,
        kind: status,
        text: cap(r.label),
        detail: r.reason ? cap(r.reason) : null,
        evidence: r.assumed ? 'inferred' : 'project_provided',
        resolve: 'brief',
      });

  const labelOf = new Map(input.rows.map((r) => [r.key, r.label]));
  const decisions: BrainDecision[] = input.confirmations.flatMap((c) => {
    const label = labelOf.get(c.key);
    return label
      ? [
          {
            key: c.key,
            source: 'confirmation' as const,
            label: label.slice(0, 300),
            by_name: c.by_name,
            version: c.version,
            at: c.at.slice(0, 40),
            evidence: 'project_provided' as const,
          },
        ]
      : [];
  });
  for (const m of input.remembered ?? [])
    decisions.push({
      key: `remembered:${m.id}`,
      source: 'remembered',
      label: cap(m.text),
      by_name: null,
      version: null,
      at: m.at.slice(0, 40),
      evidence: 'project_provided',
    });

  const rooms: BrainRoom[] = [];
  const finishes: BrainFact[] = [];
  if (input.plan) {
    const { scene } = input.plan;
    const units = simpleUnits(scene.display_units);
    const wallState = new Map(scene.walls.map((w) => [w.id, stateOfSource(w.length.source)]));
    const schedule = finishSchedule(scene, {
      generated_at: input.generatedAt,
      plan_id: input.plan.id,
      version: input.plan.version,
      scaleGate: input.scaleGate === true,
    });
    const byFinish = new Map<
      string,
      { label: string; surfaces: Set<string>; rooms: Set<string>; chosen: boolean }
    >();
    for (const room of schedule.rooms) {
      const where = room.level_name ? `${room.level_name}. ` : '';
      if (room.status !== 'measured') {
        rooms.push({
          key: room.room_id,
          text: room.room_name,
          detail: cap(`${where}No size yet`),
          evidence: 'calculated',
          floor_area_mm2: null,
          size: null,
        });
        attention.push({
          key: `room:${room.room_id}`,
          kind: 'room_no_size',
          text: cap(`${room.room_name} has no size yet`),
          detail: room.reason ? cap(room.reason) : null,
          evidence: 'calculated',
          resolve: 'plan',
        });
        continue;
      }
      const floor = room.surfaces.find((s) => s.surface === 'floor');
      const area = floor ? floor.net_mm2 : null;
      let size: MeasurementState | null = null;
      for (const s of room.surfaces) {
        const st = s.wall_id ? wallState.get(s.wall_id) : undefined;
        if (st && (size === null || MEASUREMENT_RANK[st] < MEASUREMENT_RANK[size])) size = st;
      }
      rooms.push({
        key: room.room_id,
        text: room.room_name,
        detail: cap(`${where}${area === null ? 'No floor area' : areaAbout(area, units)}`),
        evidence: 'calculated',
        floor_area_mm2: area,
        size,
      });
      for (const s of room.surfaces) {
        if (!s.finish_id) continue;
        const f = byFinish.get(s.finish_id) ?? {
          label: s.finish_label,
          surfaces: new Set<string>(),
          rooms: new Set<string>(),
          chosen: false,
        };
        f.surfaces.add(s.surface);
        f.rooms.add(room.room_name);
        // A finish a person picked (on the room, a wall face or a dado) is project-provided; one
        // that only comes from the plan's style is inferred.
        if (s.finish_from !== 'style') f.chosen = true;
        byFinish.set(s.finish_id, f);
      }
    }
    for (const [id, f] of byFinish)
      finishes.push({
        key: id,
        text: cap(f.label),
        detail: cap(
          `${(['floor', 'wall', 'ceiling'] as const)
            .filter((s) => f.surfaces.has(s))
            .map((s) => SURFACE_WORD[s])
            .join(', ')} in ${[...f.rooms].join(', ')}`,
        ),
        evidence: f.chosen ? 'project_provided' : 'inferred',
      });
  }

  // INT-02: the picture chosen for a room, beside the finishes and before them. The picture is
  // generated, so the fact says so; no new evidence or source name, which older apps would refuse.
  finishes.unshift(...chosenFacts(input.chosen));

  const sources: BrainSource[] = [];
  if (input.brief) sources.push('brief');
  sources.push('requirements', 'decisions');
  if (input.approvals) sources.push('approvals');
  if (input.plan) sources.push('plan', 'rooms', 'finishes');
  if (input.jobs) sources.push('estimates');
  if (input.remembered) sources.push('remembered');

  return {
    project_id: input.project.id,
    project_name: input.project.name,
    generated_at: input.generatedAt,
    plan_id: input.plan?.id ?? null,
    plan_version: input.plan?.version ?? null,
    plan_title: input.plan ? input.plan.title.slice(0, 120) : null,
    sources,
    attention: attention.slice(0, 400),
    asked: asked.slice(0, 40),
    decisions: decisions.slice(0, 60),
    approvals: input.approvals,
    finishes: finishes.slice(0, 100),
    constraints: constraintsOf(input).slice(0, 40),
    rooms: rooms.slice(0, 300),
  };
}

const iso = () => new Date().toISOString().replace(/\.\d{3}Z$/, '.000Z');

/**
 * P2.3 (design parity 027): `GET /home-projects/:id/brain`. The same gate and access check as the
 * home project read (`features.plan_studio`, then `projectAccess` with need `view`; a stranger gets
 * 404 NOT_FOUND). The requirement list, confirmations and plan are read in one transaction, so every
 * plan-derived section names the same plan version. The approvals record and the jobs are spine
 * routes: while `features.project_spine` is off they are not read and drop out (never a failure).
 */
@Injectable()
export class ProjectBrainService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly projects: HomeProjectsService,
    private readonly requirements: RequirementsService,
    private readonly approvals: ApprovalsService,
    private readonly jobs: ProjectJobsService,
    private readonly features: FeatureFlagsService,
    private readonly selections: AiSelectionsService,
  ) {}

  async read(actor: UserActor, id: string): Promise<ProjectBrain> {
    return buildBrain((await this.gather(actor, id)).input);
  }

  /** The access check and every record a Brain read uses. The project context (INT-01) reads it too. */
  async gather(actor: UserActor, id: string): Promise<{ input: BrainInput; role: ProjectRole }> {
    await this.projects.assertOn();
    const base = await this.handle.db.transaction(async (tx) => {
      const head = await projectAccess(tx, actor.userId, id, 'view', { missing: 'NOT_FOUND' });
      const [p] = (await tx.execute(sql`
        SELECT brief FROM home_projects WHERE id = ${id}`)) as unknown as { brief: unknown }[];
      const raw = p?.brief;
      const brief = PlanBrief.safeParse(
        typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw,
      );
      const s = await this.requirements.load(tx, id, null);
      // AI3-06 memory is owner-only in the workspace (`ownProject`) and behind two switches; the
      // Brain mirrors that: the caller's own approved, not removed `decision` lines from workspace
      // chats linked to this home project, and nothing while either switch is off.
      const memoryOn =
        (await this.features.isOn('ai_workspace')) && (await this.features.isOn('ai_project_chat'));
      const remembered = memoryOn
        ? (
            (await tx.execute(sql`
              SELECT m.id, m.text, m.created_at
                FROM design_project_memory m
                JOIN design_projects p ON p.id = m.project_id
               WHERE p.home_project_id = ${id} AND p.owner_user_id = ${actor.userId}
                 AND p.kind = 'workspace' AND p.deleted_at IS NULL
                 AND m.removed_at IS NULL AND m.approved_by_member AND m.kind = 'decision'
               ORDER BY m.created_at DESC, m.id DESC
               LIMIT 20`)) as unknown as { id: string; text: string; created_at: string | Date }[]
          ).map((r) => ({
            id: r.id,
            text: r.text,
            at: new Date(r.created_at).toISOString(),
          }))
        : null;
      return {
        remembered,
        head,
        brief: brief.success ? brief.data : null,
        state: s,
        rows: RequirementsService.rows(s),
      };
    });
    const spine = await this.features.isOn('project_spine');
    const [approvals, jobs] = spine
      ? await Promise.all([this.approvals.list(actor, id), this.jobs.list(actor, id)])
      : [null, null];
    const input: BrainInput = {
      project: { id, name: base.head.name },
      brief: base.brief,
      requirements: base.state.req,
      confirmations: base.state.confirmations,
      rows: base.rows,
      plan: base.state.plan,
      approvals: approvals?.data ?? null,
      jobs: jobs?.data ?? null,
      remembered: base.remembered,
      chosen:
        spine && base.head.role !== 'professional' ? await this.selections.chosenRooms(id) : null,
      generatedAt: iso(),
      scaleGate: await this.features.isOn('mvx_plan_scale_gate'),
    };
    return { input, role: base.head.role };
  }
}
