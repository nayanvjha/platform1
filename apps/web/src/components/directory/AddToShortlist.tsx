'use client';

import { SpineProjectList } from '@tatva/contracts';
import { useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import styles from '@/app/site/professionals/professionals.module.css';

/** HZ-08: adds to the newest home project the member can edit. */
export function AddToShortlist({ professionalId, name }: { professionalId: string; name: string }) {
  const [said, setSaid] = useState<string | null>(null);
  const add = async () => {
    const mine = await memberFetch('/me/projects', SpineProjectList);
    const project = mine.ok
      ? mine.data.data.find(
          (p) => p.invite_id === null && (p.role === 'owner' || p.role === 'editor'),
        )
      : undefined;
    if (!project) {
      setSaid(
        mine.ok
          ? 'Start a home project to keep a shortlist.'
          : 'We could not add that. Try again.',
      );
      return;
    }
    const r = await memberFetch(
      `/home-projects/${project.id}/shortlist/${professionalId}`,
      null,
      { method: 'PUT', body: {} },
    );
    setSaid(
      r.ok
        ? `Added to the shortlist for ${project.name}.`
        : r.code === 'SHORTLIST_FULL'
          ? 'That shortlist is full. Remove someone to add another.'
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
