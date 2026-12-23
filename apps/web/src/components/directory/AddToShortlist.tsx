'use client';

import { SpineProjectList } from '@tatva/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import styles from '@/app/site/professionals/professionals.module.css';

const FAILED = 'We could not add that. Try again.';

/** HZ-08: adds to the newest home project the member can edit, else keeps it in saved. Undo takes it off. */
export function AddToShortlist({ professionalId, name }: { professionalId: string; name: string }) {
  const [said, setSaid] = useState<string | null>(null);
  /** Where it was put, for Undo. Null until added. */
  const [added, setAdded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    const mine = await memberFetch('/me/projects', SpineProjectList);
    if (!mine.ok) return setSaid(FAILED);
    const project = mine.data.data.find(
      (p) => p.invite_id === null && (p.role === 'owner' || p.role === 'editor'),
    );
    const path = project
      ? `/home-projects/${project.id}/shortlist/${professionalId}`
      : `/me/saved-professionals/${professionalId}`;
    const r = await memberFetch(path, null, { method: 'PUT', body: {} });
    if (r.ok) setAdded(path);
    setSaid(
      r.ok
        ? project
          ? `Added to the shortlist for ${project.name}.`
          : 'Saved. Start a home project to build a shortlist.'
        : r.code === 'LIMIT_REACHED'
          ? 'That list is full. Remove someone to add another.'
          : FAILED,
    );
  };
  const undo = async () => {
    const r = await memberFetch(added!, null, { method: 'DELETE' });
    if (r.ok) setAdded(null);
    setSaid(r.ok ? 'Removed.' : 'We could not remove that. Try again.');
  };
  const run = async (step: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    await step();
    setBusy(false);
  };
  return (
    <>
      <button
        type="button"
        className={styles.more}
        onClick={() => void run(added ? undo : add)}
        aria-label={added ? `Undo adding ${name}` : `Add ${name} to your shortlist`}
      >
        {added ? 'Undo' : 'Add to shortlist'}
      </button>
      {said ? (
        <span className={styles.meta} role="status">
          {said}
        </span>
      ) : null}
      {added ? (
        <Link className={styles.more} href="/professionals/shortlist">
          View shortlist
        </Link>
      ) : null}
    </>
  );
}
