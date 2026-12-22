'use client';

import { ShortlistList } from '@tatva/contracts';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import styles from '@/app/site/professionals/professionals.module.css';
import { memberFetch } from '@/lib/member-api';
import { profilePath } from '@/lib/seo';

/**
 * HZ-08 FR-1 in Saved: professionals kept without a home project. The next project the member makes
 * takes them onto its shortlist. Draws nothing when there are none, unless `showEmpty`.
 */
export function SavedProfessionals({ showEmpty = false }: { showEmpty?: boolean }) {
  const [entries, setEntries] = useState<ShortlistList['entries'] | null>(null);
  const [failed, setFailed] = useState(false);
  const [removed, setRemoved] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await memberFetch('/me/saved-professionals', ShortlistList);
    setFailed(!r.ok);
    if (r.ok) setEntries(r.data.entries);
  }, []);
  // Read from the server when this opens; its answer sets the state.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => void load(), [load]);

  const change = async (id: string, method: 'PUT' | 'DELETE') => {
    const r = await memberFetch(`/me/saved-professionals/${id}`, null, {
      method,
      ...(method === 'PUT' ? { body: {} } : {}),
    });
    if (!r.ok) return setFailed(true);
    setRemoved(method === 'DELETE' ? id : null);
    await load();
  };

  if (!failed && !removed && !entries?.length)
    return showEmpty && entries ? (
      <p>
        No saved professionals yet. <Link href="/professionals">Browse professionals</Link>
      </p>
    ) : null;
  return (
    <section aria-labelledby="saved-pros-title" data-testid="saved-professionals">
      <h2 id="saved-pros-title" className="t-title-2">
        Saved professionals
      </h2>
      <p className={styles.meta}>
        Saved professionals move into your next project. People you invite to it can see them; only
        those who can edit it see the notes.
      </p>
      {removed ? (
        <p role="status">
          Removed.{' '}
          <button type="button" className={styles.more} onClick={() => void change(removed, 'PUT')}>
            Undo
          </button>
        </p>
      ) : null}
      {failed ? (
        <p role="alert">
          Something went wrong.{' '}
          <button type="button" className={styles.more} onClick={() => void load()}>
            Try again
          </button>
        </p>
      ) : null}
      <ul>
        {(entries ?? []).map((e) => {
          const name = e.available
            ? (e.business_name ?? e.display_name ?? 'A professional')
            : 'No longer available';
          return (
            <li key={e.professional_id}>
              {e.available && e.slug ? <Link href={profilePath(e.slug)}>{name}</Link> : name}
              {e.available && e.trade ? <span className={styles.meta}> {e.trade}</span> : null}{' '}
              <button
                type="button"
                className={styles.more}
                onClick={() => void change(e.professional_id, 'DELETE')}
                aria-label={`Remove ${name} from saved`}
              >
                Remove
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
