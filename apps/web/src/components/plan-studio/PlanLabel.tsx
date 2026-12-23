'use client';

import {
  ApprovalList,
  PlanDetail,
  planLabel,
  professionalApprovalOf,
  type PlanScene,
} from '@tatva/contracts';
import { currentStatus, scaleKnown, statusLadder, validatePlan } from '@tatva/design';
import { useEffect, useMemo, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import styles from './studio.module.css';

/**
 * PS-05 (FR-8): the honest label of one plan version: the level words, their one line, the version
 * and what Tatva checks do not cover. Read from the stored scene, whatever the scale gate says.
 * With `planId`, a level 4 status reads the project's approvals; without, it claims neither way.
 */
export function PlanLabel({
  scene,
  status,
  version,
  planId,
}: {
  scene: PlanScene;
  status: string;
  version?: number | null;
  planId?: string;
}) {
  const base = { planStatus: status, scaleKnown: scaleKnown(scene), version };
  const wanted =
    Boolean(planId && version) && planLabel({ ...base, hasApproval: true }).output_level === 4;
  const [recorded, setRecorded] = useState<boolean | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void (async () => {
      const plan = await memberFetch(`/plans/${planId}`, PlanDetail);
      if (!plan.ok || !plan.data.project_id) return;
      const list = await memberFetch(
        `/home-projects/${plan.data.project_id}/approvals`,
        ApprovalList,
      );
      if (list.ok && live) setRecorded(professionalApprovalOf(list.data.data, planId!, version!));
    })();
    return () => {
      live = false;
    };
  }, [wanted, planId, version]);
  const l = planLabel({ ...base, hasApproval: wanted ? recorded : null });
  return (
    <div data-testid="plan-label" data-output-level={l.output_level}>
      <p>
        <span className={styles.badge}>{l.label}</span>
      </p>
      <p className={styles.caption}>{l.hint}</p>
      {l.sizes ? <p className={styles.caption}>{l.sizes}</p> : null}
      <p className={styles.caption}>{[l.version, l.notChecked].filter(Boolean).join(' ')}</p>
    </div>
  );
}

/** PS-05 (FR-8): the same words on a card in "Your plans", worked out from the plan itself. */
export function PlanCardLabel({ scene }: { scene: PlanScene }) {
  const l = useMemo(
    () =>
      planLabel({
        planStatus: currentStatus(
          statusLadder(scene, validatePlan(scene, undefined, { extended: true }), null),
        ),
        scaleKnown: scaleKnown(scene),
      }),
    [scene],
  );
  return (
    <span className={styles.caption} data-testid="plan-card-label" title={l.hint}>
      {[l.label, l.sizes].filter(Boolean).join('. ')}
    </span>
  );
}
