import { Inject, Injectable, Logger } from '@nestjs/common';
import { planGate, planGateRefusal, validatePlan } from '@tatva/design';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import { AuditService } from '../../common/audit/audit.service';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import type { Runner } from '../conversations/conversation-views';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { readStoredPlan } from './plan-store';

/**
 * PS-05 (FR-3, FR-4, FR-6): the one server check before a plan version moves forward. It loads the
 * version's scene, recomputes the findings (`validatePlan`, extended) and applies `planGate`; it
 * never trusts stored findings or a client's count. Called inside the caller's transaction after
 * the plan row is locked, only at the transitions listed in `EVIDENCE/PS-05/transitions.md`.
 * Withdrawing, declining, saving and stepping back are never gated. Off (`mvx_plan_approval_gate`),
 * it does nothing and every transition behaves as before.
 */
export type PlanTransition =
  | 'review_request'
  | 'review_submit_ready'
  | 'construction_issue'
  | 'execution_approval'
  | 'version_approval'
  | 'drawing_approval'
  | 'professional_send';

@Injectable()
export class PlanGateService {
  private readonly log = new Logger('PlanGate');

  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly audit: AuditService,
  ) {}

  async assertPlanMayAdvance(
    tx: Runner,
    actorUserId: string,
    planId: string,
    version: number,
    transition: PlanTransition,
  ): Promise<void> {
    if (!(await this.flags.isOn('mvx_plan_approval_gate'))) return;
    // The plan row is locked here, after the switch, so off takes no lock the callers did not.
    await tx.execute(sql`SELECT 1 FROM home_plans WHERE id = ${planId} FOR UPDATE`);
    const [row] = (await tx.execute(sql`
      SELECT scene, errors FROM home_plan_versions
       WHERE plan_id = ${planId} AND version = ${version}`)) as unknown as {
      scene: unknown;
      errors: number;
    }[];
    if (!row) throw new ApiError('PLAN_VERSION_NOT_FOUND');
    const findings = validatePlan(readStoredPlan(planId, row.scene), undefined, { extended: true });
    const gate = planGate(findings);
    const recomputed = findings.filter((f) => f.severity === 'error').length;
    if (recomputed !== Number(row.errors))
      this.log.log(
        JSON.stringify({
          event: 'plan_gate_stale_findings',
          plan_id: planId,
          version,
          stored_errors: Number(row.errors),
          recomputed_errors: recomputed,
        }),
      );
    if (gate.open) return;
    const ruleIds = [...new Set(gate.blockers.map((b) => b.rule_id))];
    // Written outside the caller's transaction: the refusal rolls that back, the record stays.
    // Rule ids and the transition only, never scene content (FR-6).
    await this.handle.db.transaction((own) =>
      this.audit.write(own, {
        actor: { actorType: 'user', actorId: actorUserId },
        action: 'plan.transition_refused',
        entityType: 'home_plan',
        entityId: planId,
        after: { version, transition, rule_ids: ruleIds },
      }),
    );
    throw new ApiError(
      'PLAN_APPROVAL_NOT_READY',
      {
        reason: 'plan_has_errors',
        transition,
        version,
        rule_ids: ruleIds,
        blockers: gate.blockers.slice(0, 5),
        more: gate.more + Math.max(0, gate.blockers.length - 5),
      },
      planGateRefusal(gate) ?? undefined,
    );
  }
}
