'use client';

import {
  REDESIGN_PERSON_NOTE_MAX,
  SEND_TO_PEOPLE_COPY as C,
  type RedesignPeople,
} from '@tatva/contracts';
import { useEffect, useId, useState } from 'react';
import { readPeople, revokeShare, sendToPerson } from './workspace-client';
import { t } from './workspace-copy';
import { errorLine } from './workspace-model';
import styles from './workspace.module.css';

type Person = RedesignPeople['data'][number];
const nameOf = (p: Person) => p.first_name ?? C.someone;

/**
 * AI-12 FR-5 in the share dialog, as on the phone: the people on the home project this design is on,
 * each sent this one version with an optional note, and a live send stopped from here.
 */
export function SendToPeople({
  versionId,
  tick,
  onOpen,
}: {
  versionId: string;
  /** Goes up when the dialog stopped every share, so the list is read again. */
  tick: number;
  /** Says how many live sends there are, for the dialog's one button that stops them all. */
  onOpen: (count: number) => void;
}) {
  const id = useId();
  const [people, setPeople] = useState<RedesignPeople | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [target, setTarget] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void readPeople(versionId).then((r) => {
      if (!live) return;
      setFailed(!r.ok);
      if (!r.ok) return;
      setPeople(r.data);
      onOpen(r.data.data.filter((p) => p.share).length);
    });
    return () => {
      live = false;
    };
  }, [versionId, tick, attempt, onOpen]);

  async function send(p: Person) {
    setBusy(true);
    setError(null);
    setSaid(null);
    const words = note.trim();
    const r = await sendToPerson(
      versionId,
      words ? { user_id: p.user_id, note: words } : { user_id: p.user_id },
    );
    setBusy(false);
    if (!r.ok) {
      const gone = r.code === 'REDESIGN_SEND_TARGET_INVALID';
      if (gone) setAttempt((n) => n + 1);
      return setError(gone ? C.notOn : r.code === 'BLOCKED_TEXT' ? C.blocked : errorLine(r));
    }
    setPeople(r.data);
    onOpen(r.data.data.filter((x) => x.share).length);
    setTarget(null);
    setNote('');
    setSaid(C.sent(nameOf(p)));
  }

  async function stop(shareId: string) {
    setBusy(true);
    setError(null);
    setSaid(null);
    const r = await revokeShare(versionId, shareId);
    setBusy(false);
    if (!r.ok) return setError(errorLine(r));
    setAttempt((n) => n + 1);
  }

  const chosen = people?.data.find((p) => p.user_id === target && !p.share) ?? null;
  return (
    <fieldset className={styles.dialogFields} data-send-to-people="">
      <legend className={styles.label}>{C.heading}</legend>
      {failed ? (
        <p role="alert" className={styles.help}>
          {C.loadFailed}{' '}
          <button
            type="button"
            className={styles.linkButton}
            onClick={() => setAttempt((n) => n + 1)}
          >
            {C.retry}
          </button>
        </p>
      ) : !people ? (
        <p role="status" className={styles.help}>
          {C.loading}
        </p>
      ) : (
        <>
          <p className={styles.help}>
            {!people.project
              ? C.noProject
              : people.data.length === 0
                ? C.nobody
                : C.help(people.project.name)}
          </p>
          {people.data.map((p) =>
            p.share ? (
              <div key={p.user_id} className={styles.row}>
                <span className={styles.meta}>{C.sentTo(nameOf(p))}</span>
                <button
                  type="button"
                  className={styles.linkButton}
                  disabled={busy}
                  aria-label={`${t('ws.share.revoke')}, ${nameOf(p)}`}
                  onClick={() => void stop(p.share!.id)}
                >
                  {t('ws.share.revoke')}
                </button>
              </div>
            ) : (
              <label key={p.user_id} className={styles.iconButton}>
                <input
                  type="radio"
                  name={`${id}-person`}
                  value={p.user_id}
                  checked={target === p.user_id}
                  onChange={() => setTarget(p.user_id)}
                />{' '}
                {C.person(nameOf(p), C.role[p.role])}
              </label>
            ),
          )}
          {chosen ? (
            <>
              <label htmlFor={`${id}-note`} className={styles.label}>
                {C.note}
              </label>
              <textarea
                id={`${id}-note`}
                className={styles.input}
                rows={3}
                maxLength={REDESIGN_PERSON_NOTE_MAX}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <div className={styles.row}>
                <button
                  type="button"
                  className={styles.iconButton}
                  disabled={busy}
                  aria-label={`${C.send}, ${nameOf(chosen)}`}
                  onClick={() => void send(chosen)}
                >
                  {busy ? C.sending : C.send}
                </button>
              </div>
            </>
          ) : null}
        </>
      )}
      {error ? <p role="alert">{error}</p> : null}
      {said ? <p role="status">{said}</p> : null}
    </fieldset>
  );
}
