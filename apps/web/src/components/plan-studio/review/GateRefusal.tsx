'use client';

import { PLAN_GATE_COPY, type PlanGateRefusal } from '@tatva/contracts';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import styles from '../studio.module.css';
import type { GateHrefs } from './gate-links';

/** PS-05 (section 6): how a refusal shown over the editor leads to what must be fixed. */
export interface GateLinksValue {
  /** Close what is open and select these elements on the plan. */
  show: (elementIds: string[]) => void;
  /** Close what is open and show the Checks list. */
  checks: () => void;
}
const GateLinks = createContext<GateLinksValue | null>(null);

/** Given by the editor and the reviewer's workspace. A page of its own gives `hrefs` instead. */
export function GateLinksProvider({
  value,
  children,
}: {
  value: GateLinksValue;
  children: ReactNode;
}) {
  return <GateLinks.Provider value={value}>{children}</GateLinks.Provider>;
}

/** The same links from inside a dialog, which closes first. */
export function CloseThenGateLinks({
  onClose,
  children,
}: {
  onClose: () => void;
  children: ReactNode;
}) {
  const links = useContext(GateLinks);
  const value = useMemo(
    () =>
      links && {
        show: (ids: string[]) => {
          onClose();
          links.show(ids);
        },
        checks: () => {
          onClose();
          links.checks();
        },
      },
    [links, onClose],
  );
  return <GateLinks.Provider value={value}>{children}</GateLinks.Provider>;
}

/**
 * PS-05 (FR-5, section 6): what a refused step says when the plan version has an error: at most 5
 * blockers in the findings' own words, how many more, where to fix them and what Tatva checks do
 * not cover. Shown in words, never as a disabled button that hides the reason. Over the editor
 * each blocker leads to its element and "Open Checks" to the list; on an approval page (`hrefs`)
 * they are links to where the plan is open.
 */
export function GateRefusal({ refusal, hrefs }: { refusal: PlanGateRefusal; hrefs?: GateHrefs }) {
  const links = useContext(GateLinks);
  return (
    <div className={styles.notice} role="alert" data-testid="gate-refusal">
      <strong>{PLAN_GATE_COPY.title}</strong>
      <p>{PLAN_GATE_COPY.intro(refusal.version)}</p>
      <ul>
        {refusal.blockers.slice(0, 5).map((b) => (
          <li key={`${b.rule_id}:${b.element_ids.join(',')}`}>
            {links && b.element_ids.length > 0 ? (
              <button
                type="button"
                className={styles.linkBtn}
                onClick={() => links.show(b.element_ids)}
              >
                {b.message}
              </button>
            ) : hrefs && b.element_ids.length > 0 ? (
              <a href={hrefs.show(b.element_ids)}>{b.message}</a>
            ) : (
              b.message
            )}
          </li>
        ))}
      </ul>
      {refusal.more > 0 ? <p>{PLAN_GATE_COPY.more(refusal.more)}</p> : null}
      <p>{PLAN_GATE_COPY.next}</p>
      {links ? (
        <button type="button" className={styles.btn} onClick={links.checks}>
          {PLAN_GATE_COPY.openChecks}
        </button>
      ) : hrefs ? (
        <a className={styles.btn} href={hrefs.checks}>
          {PLAN_GATE_COPY.openChecks}
        </a>
      ) : null}
      <p>{PLAN_GATE_COPY.scope}</p>
    </div>
  );
}
