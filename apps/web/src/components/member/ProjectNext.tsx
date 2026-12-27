'use client';

import { HomeNextStepResponse, type HomeNextStep } from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { nextStepWebHref, type ProjectTools } from '@/lib/next-step-web';
import styles from './projects.module.css';

/**
 * The project's one next step, from the server's rule table (UX-04), never worked out here. It
 * draws nothing while its switch is off, when the read fails or when every step was put off. A step
 * this site has no page for says the app has it, instead of a link that goes nowhere.
 */
export function ProjectNext({
  projectId,
  tools,
  project,
  quiet = false,
}: {
  projectId: string;
  tools: ProjectTools;
  /** On Home: whose step it is, since a member with several projects cannot tell from the step. */
  project?: string;
  /** On Home under its own filled button: the step's button is the quieter one. */
  quiet?: boolean;
}) {
  const [step, setStep] = useState<HomeNextStep | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hidden, setHidden] = useState(false);
  const said = useRef<HTMLParagraphElement>(null);
  // The "Not now" button goes away with its step, so focus moves to the line that replaces it.
  useEffect(() => {
    if (hidden) said.current?.focus();
  }, [hidden, step]);
  const base = `/home-projects/${encodeURIComponent(projectId)}/next-step`;
  useEffect(() => {
    let live = true;
    void memberFetch(base, HomeNextStepResponse).then(
      (r) => live && setStep(r.ok ? r.data.step : null),
    );
    return () => {
      live = false;
    };
  }, [base]);
  if (!step && !hidden) return null;
  const gone = (
    <p ref={said} tabIndex={-1} role="status" className={styles.muted}>
      Hidden for a day.
    </p>
  );
  if (!step)
    return (
      <div className={styles.next} data-testid="project-next">
        {gone}
      </div>
    );

  const notNow = async () => {
    setBusy(true);
    setFailed(false);
    const r = await memberFetch(`${base}/dismiss`, HomeNextStepResponse, {
      method: 'POST',
      body: { step_id: step.id },
    });
    setBusy(false);
    if (r.ok) {
      setStep(r.data.step);
      setHidden(true);
    } else setFailed(true);
  };
  const href = nextStepWebHref(step, projectId, tools);
  return (
    <section className={styles.next} aria-labelledby="next-title" data-testid="project-next">
      {hidden ? gone : null}
      <p className={`t-eyebrow ${styles.eyebrow}`}>{project ? `Next for ${project}` : 'Next'}</p>
      <h2 id="next-title" className="t-title-2">
        {step.title}
      </h2>
      <p className={styles.muted}>{step.line}</p>
      <div className={styles.nextActions}>
        {href ? (
          <Link href={href} className={buttonClass(quiet ? 'secondary' : 'primary', 'md')}>
            {step.action.label}
          </Link>
        ) : (
          <p>You can do this in the Tatva app.</p>
        )}
        <button
          type="button"
          className={buttonClass('tertiary', 'md')}
          disabled={busy}
          aria-label="Not now, hide this suggestion for a day"
          onClick={() => void notNow()}
        >
          Not now
        </button>
      </div>
      {failed ? <p role="alert">That did not go through. Try again.</p> : null}
    </section>
  );
}
