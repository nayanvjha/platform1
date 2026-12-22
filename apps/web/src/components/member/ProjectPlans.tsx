'use client';

import { PlanTrashList, type HomeProjectPlan, type PlanTrashItem } from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import { useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import styles from './spine.module.css';

/**
 * PS-06 (`mvx_plan_upload_in_project`, SCR-73 plan card): the project's plans, each opening in the
 * Plan Studio in one tap, with "Upload a plan" for the people who may add one. The hub's project
 * is remembered for the upload page, which offers it as the default project to save to.
 */
export const PROJECT_PLANS_COPY = {
  title: 'Plans',
  upload: 'Upload a plan',
  empty: 'Bring a plan from your builder or architect.',
  emptyTitle: 'No plans yet',
  open: (title: string) => `Open plan: ${title}`,
  version: (n: number) => `Version ${n}`,
  trash: 'Recently deleted',
  trashHint: 'Deleted plans can be restored for 30 days.',
  restore: 'Restore',
  restoreLabel: (title: string) => `Restore plan: ${title}`,
  until: (d: string) => `Restore until ${d}`,
  restored: (title: string) => `${title} is back in this project.`,
  restoreFailed: 'This plan could not be restored. Try again.',
} as const;

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** The Plan Studio upload start for this project (`?upload=1&project=`). */
export const uploadPlanHref = (projectId: string) =>
  `/studio/plan?upload=1&project=${encodeURIComponent(projectId)}`;

export function ProjectPlans({
  projectId,
  plans,
  canAdd,
  owner = false,
  onRestored,
  fetcher,
}: {
  projectId: string;
  /** Null while the project detail loads. */
  plans: readonly HomeProjectPlan[] | null;
  canAdd: boolean;
  /** FR-8: the owner sees "Recently deleted" and can restore a plan for 30 days. */
  owner?: boolean;
  onRestored?: () => void;
  fetcher?: typeof fetch;
}) {
  const [trash, setTrash] = useState<PlanTrashItem[]>([]);
  const [said, setSaid] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!owner) return;
    let live = true;
    void memberFetch(
      `/plans/trash?project_id=${encodeURIComponent(projectId)}`,
      PlanTrashList,
      {},
      fetcher,
    ).then((r) => live && setTrash(r.ok ? r.data.items : []));
    return () => {
      live = false;
    };
  }, [owner, projectId, fetcher, tick]);
  const restore = async (p: PlanTrashItem) => {
    const r = await memberFetch(
      `/plans/${encodeURIComponent(p.id)}/restore`,
      null,
      { method: 'POST', body: {} },
      fetcher,
    );
    setSaid(r.ok ? PROJECT_PLANS_COPY.restored(p.title) : PROJECT_PLANS_COPY.restoreFailed);
    if (r.ok) {
      setTick((t) => t + 1);
      onRestored?.();
    }
  };
  if (plans === null) return null;
  return (
    <section className={styles.section} aria-labelledby="plans-title" data-testid="project-plans">
      <h2 id="plans-title" className="t-title-3">
        {PROJECT_PLANS_COPY.title}
      </h2>
      {canAdd ? (
        <a
          className={buttonClass('secondary', 'md')}
          href={uploadPlanHref(projectId)}
          data-testid="project-upload-plan"
        >
          {PROJECT_PLANS_COPY.upload}
        </a>
      ) : null}
      {plans.length === 0 ? (
        <EmptyState icon="file-upload" title={PROJECT_PLANS_COPY.emptyTitle} headingLevel={2}>
          {PROJECT_PLANS_COPY.empty}
        </EmptyState>
      ) : (
        <ul className={styles.people}>
          {plans.map((plan) => (
            <li key={plan.id} className={styles.person}>
              <a
                href={`/studio/plan?plan=${encodeURIComponent(plan.id)}`}
                aria-label={PROJECT_PLANS_COPY.open(plan.title)}
              >
                {plan.title}
              </a>
              <span className={styles.muted}>
                {PROJECT_PLANS_COPY.version(plan.current_version)} · {day(plan.updated_at)}
              </span>
              {plan.plan_label ? (
                <span className={styles.muted} data-testid="project-plan-label">
                  {plan.plan_label}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {said ? (
        <p role="status" className={styles.muted}>
          {said}
        </p>
      ) : null}
      {owner && trash.length > 0 ? (
        <div data-testid="project-plans-trash">
          <h3 className="t-body-strong">{PROJECT_PLANS_COPY.trash}</h3>
          <p className={styles.muted}>{PROJECT_PLANS_COPY.trashHint}</p>
          <ul className={styles.people}>
            {trash.map((p) => (
              <li key={p.id} className={styles.person}>
                <span>{p.title}</span>
                <span className={styles.muted}>
                  {PROJECT_PLANS_COPY.until(day(p.restore_until))}
                </span>
                <button
                  type="button"
                  className={buttonClass('secondary', 'sm')}
                  aria-label={PROJECT_PLANS_COPY.restoreLabel(p.title)}
                  onClick={() => void restore(p)}
                >
                  {PROJECT_PLANS_COPY.restore}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
