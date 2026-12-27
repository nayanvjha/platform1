'use client';

/*
 * Share sheet (02-SCREEN-SPECS 4.9), the web port of the phone's RedesignShareSheet behaviour on the
 * existing EC-018 routes: make a view link that always ends (`POST /rooms/versions/:id/shares`, 30
 * days by default), copy it, see the live links of this project
 * (`GET /rooms/projects/:projectId/sharing`) and stop one (`DELETE .../shares/:shareId`). The token
 * is in the create answer only, so a link can be copied right after it is made. Shown only while
 * the `sharing` flag is on.
 */

import {
  SAVE_SHARE_COPY,
  SAVE_SHARE_DAYS,
  SAVE_SHARE_DEFAULT_DAYS,
  type RedesignSharing,
  type RedesignVersion,
  type SaveShareDays,
} from '@tatva/contracts';
import { useCallback, useEffect, useId, useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { SendToPeople } from './SendToPeople';
import { createShare, readSharing, revokeAllShares, revokeShare } from './workspace-client';
import { t } from './workspace-copy';
import { errorLine, shortDate, versionName } from './workspace-model';
import styles from './workspace.module.css';

export function ShareDialog({
  projectId,
  version,
  onClose,
  shortLinks = false,
}: {
  projectId: string;
  version: RedesignVersion | null;
  onClose: () => void;
  /** AI-12 (`mvx_ai_save_share`): links of 1, 7 or 14 days, and one button that stops them all. */
  shortLinks?: boolean;
}) {
  const id = useId();
  const [sharing, setSharing] = useState<RedesignSharing | null>(null);
  const [made, setMade] = useState<{ url: string; expires: string } | null>(null);
  const [days, setDays] = useState<SaveShareDays>(SAVE_SHARE_DEFAULT_DAYS);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  /** AI-12 FR-5: live sends to people on the home project, and when to read them again. */
  const [peopleOpen, setPeopleOpen] = useState(0);
  const [peopleTick, setPeopleTick] = useState(0);

  const load = useCallback(async () => {
    const r = await readSharing(projectId);
    if (r.ok) setSharing(r.data);
  }, [projectId]);

  // The page gives each version its own dialog (a `key`), so every open starts empty.
  useEffect(() => {
    if (!version) return;
    let live = true;
    void readSharing(projectId).then((r) => {
      if (live && r.ok) setSharing(r.data);
    });
    return () => {
      live = false;
    };
  }, [version, projectId]);

  async function make() {
    if (!version) return;
    setBusy(true);
    setError(null);
    const r = await createShare(version.id, shortLinks ? days : '30_days');
    setBusy(false);
    if (!r.ok) return setError(errorLine(r));
    setMade({ url: `${window.location.origin}${r.data.path}`, expires: r.data.expires_at });
    void load();
  }

  async function stop(versionId: string, shareId: string) {
    setError(null);
    const r = await revokeShare(versionId, shareId);
    if (!r.ok) return setError(errorLine(r));
    if (made) setMade(null);
    void load();
  }

  async function stopAll() {
    if (!version) return;
    setError(null);
    setBusy(true);
    const r = await revokeAllShares(version.id);
    setBusy(false);
    if (!r.ok) return setError(errorLine(r));
    setMade(null);
    setPeopleTick((n) => n + 1);
    setSaid(
      r.data.revoked > 0
        ? `${SAVE_SHARE_COPY.stoppedAll} ${SAVE_SHARE_COPY.copiesStay}`
        : SAVE_SHARE_COPY.noneOpen,
    );
    void load();
  }

  async function copy() {
    if (!made) return;
    try {
      await navigator.clipboard.writeText(made.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const links = sharing?.links ?? [];
  return (
    <Dialog
      open={version !== null}
      title={t('ws.share.title')}
      body={version ? versionName(version) : undefined}
      confirmLabel={t('ws.share.link')}
      submitting={busy}
      error={error}
      onConfirm={() => void make()}
      onClose={onClose}
    >
      <div className={styles.dialogFields}>
        {shortLinks ? (
          <fieldset className={styles.row}>
            <legend className={styles.label}>How long the link works</legend>
            {SAVE_SHARE_DAYS.map((n) => (
              <label key={n} className={styles.iconButton}>
                <input
                  type="radio"
                  name={`${id}-days`}
                  value={n}
                  checked={days === n}
                  onChange={() => setDays(n)}
                />{' '}
                {SAVE_SHARE_COPY.days[n]}
              </label>
            ))}
          </fieldset>
        ) : null}
        {made ? (
          <>
            <label htmlFor={`${id}-link`} className={styles.label}>
              {t('ws.share.link')}
            </label>
            <input
              id={`${id}-link`}
              className={styles.input}
              readOnly
              value={made.url}
              data-share-link
            />
            <p className={styles.help}>
              {t('ws.share.expires', { date: shortDate(made.expires) })}
            </p>
            <div className={styles.row}>
              <button type="button" className={styles.iconButton} onClick={() => void copy()}>
                {t('ws.share.copy')}
              </button>
              {copied ? (
                <span className={styles.meta} role="status">
                  {t('ws.share.copied')}
                </span>
              ) : null}
            </div>
          </>
        ) : null}
        {links.length > 0 ? (
          <ul className={styles.versions}>
            {links.map((l) => (
              <li key={l.id} className={styles.row} data-share={l.id}>
                <span className={styles.meta}>
                  {`${t('ws.versions.kind_ai_redesign')} ${l.version_number}. `}
                  {t('ws.share.expires', { date: shortDate(l.expires_at) })}
                </span>
                <button
                  type="button"
                  className={styles.linkButton}
                  onClick={() => void stop(l.version_id, l.id)}
                >
                  {t('ws.share.revoke')}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {shortLinks && version ? (
          <SendToPeople versionId={version.id} tick={peopleTick} onOpen={setPeopleOpen} />
        ) : null}
        {shortLinks &&
        version &&
        (peopleOpen > 0 ||
          [...links, ...(sharing?.conversations ?? [])].some(
            (l) => l.version_id === version.id,
          )) ? (
          <div>
            <button
              type="button"
              className={styles.iconButton}
              disabled={busy}
              data-share-stop-all=""
              onClick={() => void stopAll()}
            >
              {SAVE_SHARE_COPY.stopAll}
            </button>
            <p className={styles.help}>{SAVE_SHARE_COPY.copiesStay}</p>
          </div>
        ) : null}
        {said ? <p role="status">{said}</p> : null}
      </div>
    </Dialog>
  );
}
