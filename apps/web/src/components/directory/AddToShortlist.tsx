'use client';

import { SpineProjectList } from '@tatva/contracts';
import { useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import styles from '@/app/site/professionals/professionals.module.css';

/** HZ-08: adds to the newest home project the member can edit, else keeps it in saved. */
export function AddToShortlist({ professionalId, name }: { professionalId: string; name: string }) {
  const [said, setSaid] = useState<string | null>(null);
  const add = async () => {
    const mine = await memberFetch('/me/projects', SpineProjectList);
    const project = mine.ok
      ? mine.data.data.find(
          (p) => p.invite_id === null && (p.role === 'owner' || p.role === 'editor'),
        )
      : undefined;
    if (!mine.ok) return setSaid('We could not add that. Try again.');
    const r = await memberFetch(
      project
        ? `/home-projects/${project.id}/shortlist/${professionalId}`
        : `/me/saved-professionals/${professionalId}`,
      null,
      { method: 'PUT', body: {} },
    );
    setSaid(
      r.ok
        ? project
          ? `Added to the shortlist for ${project.name}.`
          : 'Saved. Start a home project to build a shortlist.'
        : r.code === 'LIMIT_REACHED'
          ? 'That list is full. Remove someone to add another.'
          : 'We could not add that. Try again.',
    );
  };
  return (
    <>
      <button
        type="button"
        className={styles.more}
        onClick={() => void add()}
        aria-label={`Add ${name} to your shortlist`}
      >
        Add to shortlist
      </button>
      {said ? (
        <span className={styles.meta} role="status">
          {said}
        </span>
      ) : null}
    </>
  );
}
