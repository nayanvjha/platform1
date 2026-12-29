import { Inject, Injectable } from '@nestjs/common';
import {
  SITE_CORRECTION_OWNER_WARNING,
  type ApplySiteCorrections,
  type PlanScene,
  type SiteCorrectionPreview,
  type SiteCorrectionProposal,
  type SiteCorrectionsApplied,
  type SiteMeasurement,
} from '@tatva/contracts';
import {
  applyPlanCommand,
  insideFaceWallLengths,
  proposeSiteCorrections,
  type SiteCorrectionProposal as DesignProposal,
  type SiteReadingInput,
} from '@tatva/design';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import type { Runner } from '../conversations/conversation-views';
import { planAccess } from '../plans/plan-access';
import { PlansService } from '../plans/plans.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';

const day = (v: Date) =>
  v.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

interface VisitRow {
  id: string;
  plan_id: string;
  version: number;
  owner_user_id: string;
  visitor_user_id: string | null;
  visitor_name_snapshot: string;
  status: string;
  result_version: number | null;
  tolerance_mm: number | null;
  current_version: number;
}

/**
 * PS-03 (FR-4, FR-6, FR-7): site visit corrections. A real disagreement between an inside-face
 * reading and the plan becomes a proposal; only the plan owner applies one, as one new version
 * written through the plans save path (version limit, archived project, kept locks and reviews).
 * The proposals are always worked out here from the stored readings, never taken from a client.
 * Nothing here writes `site_visits` or `site_measurements`, and no wall becomes `site_verified`
 * (the save path keeps none). Off with `features.plan_site_visit` (counsel) or
 * `features.mvx_plan_site_inside_face`.
 */
@Injectable()
export class SiteCorrectionsService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly settings: SettingsService,
    private readonly plans: PlansService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.handle.db;
  }

  private async assertOn(): Promise<void> {
    const visits = SETTING.planSiteVisit;
    const inside = SETTING.mvxPlanSiteInsideFaceFeatures;
    if (!(await this.settings.get(visits.key, visits.schema)).enabled)
      throw new ApiError('NOT_FOUND');
    if (!(await this.settings.get(inside.key, inside.schema)).enabled)
      throw new ApiError('NOT_FOUND');
  }

  /** The visit when `me` is its owner or its visitor; anyone else gets 404. */
  private async visit(runner: Runner, me: string, visitId: string): Promise<VisitRow> {
    const rows = (await runner.execute(sql`
      SELECT v.id, v.plan_id, v.version, v.owner_user_id, v.visitor_user_id, v.visitor_name_snapshot,
             v.status, v.result_version, v.tolerance_mm, p.current_version
        FROM site_visits v
        JOIN home_plans p ON p.id = v.plan_id AND p.deleted_at IS NULL
       WHERE v.id = ${visitId} AND (v.owner_user_id = ${me} OR v.visitor_user_id = ${me})
         AND v.status <> 'withdrawn'`)) as unknown as VisitRow[];
    if (!rows[0]) throw new ApiError('NOT_FOUND');
    return rows[0];
  }

  private static submitted(v: VisitRow): asserts v is VisitRow & {
    result_version: number;
    tolerance_mm: number;
  } {
    if (v.status !== 'submitted' || v.result_version === null || v.tolerance_mm === null)
      throw new ApiError('PLAN_SITE_STATE', { status: v.status });
  }

  private async scene(runner: Runner, planId: string, version: number): Promise<PlanScene> {
    const [row] = (await runner.execute(sql`
      SELECT scene FROM home_plan_versions WHERE plan_id = ${planId} AND version = ${version}`)) as unknown as {
      scene: unknown;
    }[];
    if (!row) throw new ApiError('NOT_FOUND');
    return PlansService.readStored(planId, row.scene);
  }

  private async readings(runner: Runner, visitId: string): Promise<SiteReadingInput[]> {
    const rows = (await runner.execute(sql`
      SELECT m.element_id, m.measured_mm, m.basis, m.room_id,
             (SELECT count(*)::int FROM site_measurement_photos ph WHERE ph.measurement_id = m.id) AS photos
        FROM site_measurements m
       WHERE m.visit_id = ${visitId} ORDER BY m.element_id`)) as unknown as {
      element_id: string;
      measured_mm: number;
      basis: SiteMeasurement['basis'] | null;
      room_id: string | null;
      photos: number;
    }[];
    return rows.map((r) => ({
      element_id: r.element_id,
      measured_mm: r.measured_mm,
      photos: r.photos,
      basis: r.basis ?? null,
      room_id: r.room_id,
    }));
  }

  /** How a version made by `apply` begins its note. */
  private static noteStart(v: VisitRow): string {
    return `Corrected from site visit by ${v.visitor_name_snapshot}, `;
  }

  /**
   * The plan moved on since the visit. Versions that only applied this visit's own corrections do
   * not count: the owner applies one, then the next, and each is worked out on what the last left.
   */
  private async movedOn(runner: Runner, v: VisitRow & { result_version: number }) {
    if (v.current_version === v.result_version) return false;
    const start = SiteCorrectionsService.noteStart(v);
    const [own] = (await runner.execute(sql`
      SELECT count(*)::int AS n FROM home_plan_versions
       WHERE plan_id = ${v.plan_id} AND version > ${v.result_version}
         AND version <= ${v.current_version} AND kind = 'save'
         AND left(note, ${start.length}::int) = ${start}`)) as unknown as { n: number }[];
    return own!.n !== v.current_version - v.result_version;
  }

  /**
   * FR-6: read only, for the visit's owner or visitor. A correction the plan as it stands no longer
   * needs is left out, so one that was applied is not listed as still to do.
   */
  async preview(actor: UserActor, visitId: string): Promise<SiteCorrectionPreview> {
    await this.assertOn();
    const v = await this.visit(this.db, actor.userId, visitId);
    SiteCorrectionsService.submitted(v);
    const readings = await this.readings(this.db, visitId);
    const measured = await this.scene(this.db, v.plan_id, v.version);
    let scene = measured;
    let proposals = proposeSiteCorrections(measured, readings, v.tolerance_mm);
    if (v.current_version !== v.result_version) {
      const found = new Set(proposals.map((p) => p.id));
      scene = await this.scene(this.db, v.plan_id, v.current_version);
      proposals = proposeSiteCorrections(scene, readings, v.tolerance_mm).filter((p) =>
        found.has(p.id),
      );
    }
    return {
      visit_id: v.id,
      plan_id: v.plan_id,
      measured_version: v.version,
      result_version: v.result_version,
      current_version: v.current_version,
      stale: await this.movedOn(this.db, v),
      can_apply: v.owner_user_id === actor.userId,
      owner_warning: SITE_CORRECTION_OWNER_WARNING,
      proposals: proposals.map((p) => toContract(scene, p)),
    };
  }

  /**
   * FR-6, FR-7: the plan owner applies the chosen `apply_side_move` proposals as one new version.
   * Each is worked out again on the scene the previous one left (two readings of one room must not
   * move it twice); the result must hold every chosen reading within 1 mm (AC-6), else nothing is
   * written. A member who is not the owner gets 403; a stranger 404; a plan that moved on since the
   * visit 409 `PLAN_SITE_VERSION_STALE`.
   */
  async apply(
    actor: UserActor,
    planId: string,
    body: ApplySiteCorrections,
  ): Promise<SiteCorrectionsApplied> {
    await this.assertOn();
    await this.plans.assertOn();
    const me = actor.userId;
    return this.db.transaction(async (tx) => {
      const { plan, role } = await planAccess(tx, me, planId, 'read', true);
      if (role !== 'owner') throw new ApiError('FORBIDDEN', { reason: 'plan_owner_only' });
      const v = await this.visit(tx, me, body.visit_id);
      if (v.plan_id !== planId || v.owner_user_id !== me) throw new ApiError('NOT_FOUND');
      SiteCorrectionsService.submitted(v);
      if (await this.movedOn(tx, { ...v, current_version: plan.current_version }))
        throw new ApiError('PLAN_SITE_VERSION_STALE', { current_version: plan.current_version });
      const readings = await this.readings(tx, v.id);
      let scene = await this.scene(tx, planId, plan.current_version);
      const applied: string[] = [];
      for (const id of body.proposal_ids) {
        const found = proposeSiteCorrections(scene, readings, v.tolerance_mm).find(
          (p) => p.id === id,
        );
        // Already within tolerance after an earlier move in this apply: nothing left to do.
        if (!found) {
          if (!readings.some((r) => `${r.element_id}@${r.room_id}` === id))
            throw new ApiError('PLAN_SITE_MEASUREMENT_INVALID', {
              reason: 'unknown_proposal',
              proposal_id: id,
            });
          continue;
        }
        if (found.outcome !== 'apply_side_move' || !found.command)
          throw new ApiError('PLAN_SITE_MEASUREMENT_INVALID', {
            reason: 'not_applicable',
            proposal_id: id,
            outcome: found.outcome,
          });
        scene = applyPlanCommand(scene, found.command);
        applied.push(id);
      }
      if (applied.length === 0)
        throw new ApiError('PLAN_SITE_STATE', { reason: 'nothing_to_apply' });
      const inside = insideFaceWallLengths(scene);
      for (const id of applied) {
        const r = readings.find((x) => `${x.element_id}@${x.room_id}` === id)!;
        const got = inside.get(r.element_id)?.get(r.room_id!);
        if (got === undefined || Math.abs(got - r.measured_mm) > 1)
          throw new ApiError('PLAN_SITE_STATE', {
            reason: 'corrections_conflict',
            proposal_id: id,
          });
      }
      const note = `${SiteCorrectionsService.noteStart(v)}${day(new Date())}`.slice(0, 200);
      const saved = await this.plans.saveIn(tx, actor, planId, {
        base_version: plan.current_version,
        scene,
        note,
        kind: 'save',
      });
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: me },
        action: 'site_visit.corrections_applied',
        entityType: 'home_plan',
        entityId: planId,
        after: { visit_id: v.id, version: saved.current_version, proposals: applied },
      });
      return { plan_id: planId, version: saved.current_version, applied, note };
    });
  }
}

const SIDE_WORDS = { north: 'north', east: 'east', south: 'south', west: 'west' } as const;

/** A design proposal as the contract sends it, with the words a person reads. */
function toContract(scene: PlanScene, p: DesignProposal): SiteCorrectionProposal {
  const room = scene.rooms.find((r) => r.id === p.room_id)?.name ?? 'this room';
  const size = `${Math.abs(p.delta_mm).toLocaleString('en-IN')} mm ${p.delta_mm > 0 ? 'longer' : 'shorter'}`;
  const move =
    p.command && p.command.type === 'move_room_side'
      ? { side: p.command.side, delta_mm: Math.round(p.command.delta_mm) }
      : null;
  const words =
    p.outcome === 'apply_side_move' && move
      ? `Move the ${SIDE_WORDS[move.side]} side of ${room}: the wall is ${size} inside, as measured.`
      : p.outcome === 'ambiguous'
        ? `Measure this wall in ${room} again: the readings disagree.`
        : `Redraw this wall of ${room} in Plan Studio: it is ${size} inside, as measured.`;
  return {
    id: p.id,
    wall_id: p.wall_id,
    room_id: p.room_id,
    room_name: room,
    measured_inside_mm: p.measured_inside_mm,
    drawn_inside_mm: p.drawn_inside_mm,
    implied_centre_mm: p.implied_centre_mm,
    delta_mm: p.delta_mm,
    outcome: p.outcome,
    move,
    words,
    reason: p.reason,
  };
}
