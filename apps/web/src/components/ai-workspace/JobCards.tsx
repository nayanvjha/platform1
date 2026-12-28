'use client';

import {
  applyJob,
  FURNISH_LEVELS,
  furnishLevelOf,
  JOB_COPY,
  jobOf,
  jobSuggestion,
  MAIN_JOBS,
  MORE_JOBS,
  twoStepJob,
  type DesignerJob,
  type WorkspaceReading,
  type WorkspaceSettings,
  whatStays,
} from '@tatva/contracts';
import { useState } from 'react';
import { RadioGroup } from './RadioGroup';
import styles from './workspace.module.css';

/**
 * AI-04 (`mvx_ai_modes`): the two plain jobs on the web, with the same words and the same settings
 * as the phone's job step. Choosing only edits the draft; nothing is made until Generate.
 */
export function JobCards({
  draft,
  onChange,
  reading,
  photoTools,
  disabled,
}: {
  draft: WorkspaceSettings;
  onChange: (next: WorkspaceSettings) => void;
  reading: WorkspaceReading | null;
  photoTools: boolean;
  disabled: boolean;
}) {
  const job = jobOf(draft);
  const [showMore, setShowMore] = useState((MORE_JOBS as readonly DesignerJob[]).includes(job));
  const [answered, setAnswered] = useState(false);
  const suggestion = jobSuggestion(reading);
  const pick = (next: DesignerJob) => onChange(applyJob(draft, next, photoTools, true));
  const answer = (next: DesignerJob) => {
    setAnswered(true);
    pick(next);
  };
  const jobs: readonly DesignerJob[] =
    photoTools && showMore ? [...MAIN_JOBS, ...MORE_JOBS] : MAIN_JOBS;
  const level = furnishLevelOf(draft);
  return (
    <div data-testid="ws-jobs">
      {suggestion === 'furnish' && !answered ? (
        <div data-testid="ws-empty-question">
          <p>{JOB_COPY.emptyQuestion}</p>
          <button
            type="button"
            className={styles.linkButton}
            disabled={disabled}
            onClick={() => answer('furnish')}
          >
            {JOB_COPY.emptyYes}
          </button>{' '}
          <button
            type="button"
            className={styles.linkButton}
            disabled={disabled}
            onClick={() => answer('redesign')}
          >
            {JOB_COPY.emptyNo}
          </button>
        </div>
      ) : null}
      {suggestion === 'redesign' && job === 'furnish' ? (
        <div data-testid="ws-furnished-warning">
          <p>{JOB_COPY.furnishedWarning}</p>
          <button
            type="button"
            className={styles.linkButton}
            disabled={disabled}
            onClick={() => pick('redesign')}
          >
            {JOB_COPY.switchToRedesign}
          </button>
        </div>
      ) : null}
      <RadioGroup
        label={JOB_COPY.title}
        kind="tile"
        choices={jobs.map((j) => ({ value: j, label: JOB_COPY.jobs[j].name }))}
        value={job}
        onChange={pick}
        disabled={disabled}
      />
      <p className={styles.help}>{JOB_COPY.jobs[job].body}</p>
      {twoStepJob(job, photoTools) ? <p className={styles.help}>{JOB_COPY.twoStepCost}</p> : null}
      {photoTools ? (
        <button
          type="button"
          className={styles.linkButton}
          aria-expanded={showMore}
          onClick={() => setShowMore((v) => !v)}
        >
          {showMore ? JOB_COPY.fewerWays : JOB_COPY.moreWays}
        </button>
      ) : null}
      {job === 'furnish' ? (
        <>
          <RadioGroup
            label={JOB_COPY.furnishTitle}
            kind="segment"
            choices={FURNISH_LEVELS.map((f) => ({
              value: f,
              label: JOB_COPY.furnishLevels[f].name,
            }))}
            value={level}
            onChange={(furnishing) => onChange({ ...draft, furnishing })}
            disabled={disabled}
          />
          <p className={styles.help}>{JOB_COPY.furnishLevels[level].body}</p>
        </>
      ) : null}
      {job === 'redesign' && photoTools ? (
        <>
          <div>
            <label>
              <input
                type="checkbox"
                role="switch"
                checked={draft.keep_furniture !== false}
                disabled={disabled}
                onChange={(e) =>
                  onChange(
                    applyJob(
                      { ...draft, keep_furniture: e.target.checked },
                      'redesign',
                      true,
                      true,
                    ),
                  )
                }
              />{' '}
              {JOB_COPY.keepFurniture}
            </label>
          </div>
          <p className={styles.help}>
            {draft.keep_furniture !== false ? JOB_COPY.keepFurnitureOn : JOB_COPY.keepFurnitureOff}
          </p>
          <p className={styles.help}>
            {`${JOB_COPY.whatStaysTitle}: `}
            {whatStays(draft.keep_furniture !== false)
              .map((w) => `\u2713 ${w}`)
              .join('  ')}
          </p>
        </>
      ) : null}
      <p className={styles.help}>{JOB_COPY.scaleNote}</p>
    </div>
  );
}
