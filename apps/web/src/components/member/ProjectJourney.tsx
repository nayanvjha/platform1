'use client';

import {
  JOURNEY_STAGE_LABEL,
  JOURNEY_STATE_WORD,
  JOURNEY_WORDS as W,
  ProjectJourney as Journey,
  type JourneyStage,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { refWebHref } from '@/lib/job-hub';
import { memberFetch } from '@/lib/member-api';
import styles from './quote.module.css';

/**
 * INT-07 FR-3 (switch `mvx_brain_panel`): the project's seven steps from its own records, each with
 * its state in words and what was counted. The next step itself stays in the block below it.
 */
export function ProjectJourney({ projectId, refresh }: { projectId: string; refresh: number }) {
  const base = `/home-projects/${encodeURIComponent(projectId)}/journey`;
  const [j, setJ] = useState<Journey | null>(null);
  const [failed, setFailed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    void memberFetch(base, Journey).then((r) => {
      if (!live) return;
      setFailed(!r.ok);
      if (r.ok) setJ(r.data);
    });
    return () => {
      live = false;
    };
  }, [base, refresh, tick]);
  if (failed && !j) return <ErrorPanel onRetry={() => setTick((n) => n + 1)} />;
  if (!j)
    return (
      <p role="status" className={styles.muted}>
        Loading
      </p>
    );
  const mark = async (s: JourneyStage, needed: boolean) => {
    setBusy(true);
    setSaveFailed(false);
    const r = await memberFetch(`${base}/stages/${s.key}/${needed ? 'unskip' : 'skip'}`, Journey, {
      method: 'POST',
      body: {},
    });
    setBusy(false);
    if (r.ok) setJ(r.data);
    else setSaveFailed(true);
  };
  return (
    <section className={styles.tight} aria-labelledby="journey-title" data-testid="project-journey">
      <h2 id="journey-title" className="t-title-2">
        {W.title}
      </h2>
      <ol className={styles.steps}>
        {j.stages.map((s, i) => {
          const name = JOURNEY_STAGE_LABEL[s.key];
          const now = s.state === 'current';
          const label = W.step(
            i + 1,
            j.stages.length,
            name,
            now ? 'current' : JOURNEY_STATE_WORD[s.state],
          );
          const href = s.link ? refWebHref(s.link, projectId) : null;
          const skipped = s.state === 'skipped';
          return (
            <li key={s.key} className={styles.step} aria-current={now ? 'step' : undefined}>
              {href ? (
                <Link href={href} aria-label={label}>
                  {name}
                </Link>
              ) : (
                <span>{name}</span>
              )}
              <span className={styles.small}>
                {[JOURNEY_STATE_WORD[s.state], ...s.counts].join('. ')}
              </span>
              {j.can_skip && (now || skipped) ? (
                <button
                  type="button"
                  className={buttonClass('tertiary')}
                  aria-label={skipped ? W.neededFor(name) : W.notNeededFor(name)}
                  disabled={busy}
                  onClick={() => void mark(s, skipped)}
                >
                  {skipped ? W.needed : W.notNeeded}
                </button>
              ) : null}
            </li>
          );
        })}
      </ol>
      {saveFailed ? <p role="alert">{W.saveFailed}</p> : null}
    </section>
  );
}
