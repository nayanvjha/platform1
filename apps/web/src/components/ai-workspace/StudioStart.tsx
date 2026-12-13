'use client';

/*
 * AI3-14: "Start a design" on the Studio home (web). Only starts that exist are listed: a photo of
 * the room (the workspace's own new design) and a floor plan (Plan Studio, only while its server
 * switch is on). "Start from an idea" (AI3-07) and "Your designs" stay their own sections below.
 * The web has no moodboard list, so no moodboard start is shown here (the phone shows its boards).
 * AHS-P06.6: while `ahs_photo_tools` is on, three guided photo starts follow (renovate a room, renew
 * an old home, the outside of a house); each opens a new design with its flow chosen.
 */

import Link from 'next/link';
import { useId } from 'react';
import { WorkspacePhotoFlow } from '@tatva/contracts';
import { useOnline } from '@/components/ui/useOnline';
import { WORKSPACE_PATH } from './paths';
import { FLOW_BODIES, FLOW_NAMES } from './photo-flows-copy';
import { UX_COPY } from './studio-ux';
import styles from './workspace.module.css';

export const PLAN_STUDIO_PATH = '/studio/plan';

export function StudioStart({
  plan,
  photoFlows = false,
}: {
  plan: boolean;
  /** AHS-P06.6: `ahs_photo_tools` is on (the guided photo starts are listed). */
  photoFlows?: boolean;
}) {
  const headingId = useId();
  const online = useOnline();
  if (!online && !plan) return null;
  return (
    <section className={styles.panel} aria-labelledby={headingId} data-studio-start="">
      <h2 id={headingId} className="t-title-3">
        {UX_COPY.startTitle}
      </h2>
      <ul className={styles.spine}>
        {online ? (
          <li>
            <Link className={styles.spineStep} href={`${WORKSPACE_PATH}?new=1`} data-start="photo">
              <span className={styles.spineText}>
                <span>{UX_COPY.startPhoto}</span>
                <span className={styles.meta}>{UX_COPY.startPhotoBody}</span>
              </span>
            </Link>
          </li>
        ) : null}
        {plan ? (
          <li>
            <Link className={styles.spineStep} href={PLAN_STUDIO_PATH} data-start="plan">
              <span className={styles.spineText}>
                <span>{UX_COPY.startPlan}</span>
                <span className={styles.meta}>{UX_COPY.startPlanBody}</span>
              </span>
            </Link>
          </li>
        ) : null}
        {online && photoFlows
          ? WorkspacePhotoFlow.options.map((flow) => (
              <li key={flow}>
                <Link
                  className={styles.spineStep}
                  href={`${WORKSPACE_PATH}?new=1&flow=${flow}`}
                  data-start={flow}
                >
                  <span className={styles.spineText}>
                    <span>{FLOW_NAMES[flow]}</span>
                    <span className={styles.meta}>{FLOW_BODIES[flow]}</span>
                  </span>
                </Link>
              </li>
            ))
          : null}
      </ul>
    </section>
  );
}
