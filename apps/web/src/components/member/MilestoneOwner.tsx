'use client';

import {
  CLIENT_FEATURE,
  HEADER,
  MilestoneDetail,
  MilestoneOwnerChoices,
  type MilestoneOwner as Owner,
  type ProjectSide,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { useId, useRef, useState } from 'react';
import { HUB as H, ownerRole, ownerWord } from '@/lib/job-hub';
import { memberFetch } from '@/lib/member-api';
import styles from './quote.module.css';

/** QA-05: the API adds `owner` to a milestone only for a client that says it reads it. */
export const READS_OWNER = { [HEADER.clientFeatures]: CLIENT_FEATURE.milestoneOwner };

/** The choice that stands for an owner this reader may not know: never sent, it keeps who is there. */
const KEEP = 'keep';

/**
 * QA-05: who looks after a milestone. Either person of the job may say so until it is confirmed. The
 * list is read when "Change" is pressed, so somebody who has left since is not offered.
 */
export function MilestoneOwner({
  jobId,
  id,
  owner,
  mySide,
  canChange,
  online,
  onSaved,
  onStale,
}: {
  jobId: string;
  id: string;
  owner: Owner | null;
  mySide: ProjectSide;
  canChange: boolean;
  online: boolean;
  onSaved: (next: MilestoneDetail) => void;
  /** The milestone changed meanwhile: read it again. */
  onStale: () => void;
}) {
  const base = `/projects/${encodeURIComponent(jobId)}`;
  const field = useId();
  const change = useRef<HTMLButtonElement>(null);
  const [choices, setChoices] = useState<MilestoneOwnerChoices['data'] | null>(null);
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);

  const hidden = owner !== null && owner.ref === null;

  const read = async () => {
    setBusy(true);
    const r = await memberFetch(`${base}/milestone-owners`, MilestoneOwnerChoices);
    setBusy(false);
    if (!r.ok) return setSaid({ text: H.ownersFailed, bad: true });
    setChoices(r.data.data);
    setChosen(hidden ? KEEP : (r.data.data.find((c) => c.ref === owner?.ref)?.ref ?? ''));
  };
  const close = () => {
    setChoices(null);
    // The button comes back in place of the form, so the keyboard stays where it was.
    window.setTimeout(() => change.current?.focus(), 0);
  };
  const save = async () => {
    setSaid(null);
    if (chosen === KEEP) return close();
    setBusy(true);
    const r = await memberFetch(
      `${base}/milestones/${encodeURIComponent(id)}/owner`,
      MilestoneDetail,
      {
        method: 'PUT',
        body: { owner: chosen || null },
        headers: READS_OWNER,
      },
    );
    setBusy(false);
    if (r.ok) {
      setSaid({ text: H.ownerSaved, bad: false });
      close();
      onSaved(r.data);
    } else if (r.code === 'VALIDATION_FAILED') {
      setSaid({ text: H.ownerLeft, bad: true });
      await read();
    } else if (r.code === 'PROJECT_STATE') {
      setSaid({ text: H.ownerStale, bad: true });
      close();
      onStale();
    } else setSaid({ text: H.ownerFailed, bad: true });
  };

  return (
    <div className={styles.tight} data-testid="milestone-owner">
      <p>
        {H.owner}: {ownerWord(owner, mySide)}
      </p>
      {!canChange ? null : choices === null ? (
        <button
          ref={change}
          type="button"
          className={buttonClass('secondary')}
          disabled={busy || !online}
          onClick={() => {
            setSaid(null);
            void read();
          }}
        >
          {owner === null ? H.ownerChoose : H.ownerChange}
        </button>
      ) : (
        <>
          <div className={styles.field}>
            <label htmlFor={field}>{H.owner}</label>
            <select
              id={field}
              value={chosen}
              disabled={busy}
              autoFocus
              aria-describedby={`${field}-help`}
              onChange={(e) => setChosen(e.target.value)}
            >
              {hidden ? <option value={KEEP}>{H.ownerHidden}</option> : null}
              <option value="">{H.ownerNone}</option>
              {choices.map((c) => (
                <option key={c.ref} value={c.ref}>
                  {`${c.ref === mySide ? H.ownerYou : c.name} (${ownerRole(c.ref)})`}
                </option>
              ))}
            </select>
            <span id={`${field}-help`} className={styles.small}>
              {H.ownerHelp}
            </span>
          </div>
          <button
            type="button"
            className={buttonClass('secondary')}
            disabled={busy || !online}
            onClick={() => void save()}
          >
            {H.ownerSave}
          </button>
          <button
            type="button"
            className={buttonClass('secondary')}
            disabled={busy}
            onClick={() => {
              setSaid(null);
              close();
            }}
          >
            {H.ownerCancel}
          </button>
        </>
      )}
      {said ? <p role={said.bad ? 'alert' : 'status'}>{said.text}</p> : null}
    </div>
  );
}
