'use client';

import { SpineProjectList } from '@tatva/contracts';
import { useCallback, useEffect, useState } from 'react';
import styles from '@/app/site/professionals/professionals.module.css';
import { memberFetch } from '@/lib/member-api';
import { ShortlistPanel } from '../sharing/ShortlistPanel';
import { SavedProfessionals } from './SavedProfessionals';

type Project = SpineProjectList['data'][number];

/**
 * HZ-08: the shortlist of one of the member's home projects, first the one "Add to shortlist" uses.
 * With no project it is what they saved. Never a project they are on as a professional.
 */
export function MemberShortlist({ consultation = false }: { consultation?: boolean }) {
  const [projects, setProjects] = useState<Project[] | 'failed' | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await memberFetch('/me/projects', SpineProjectList);
    if (!r.ok) return setProjects('failed');
    const mine = r.data.data.filter((p) => p.invite_id === null && p.role !== 'professional');
    setProjects(mine);
    setPicked((mine.find((p) => p.role === 'owner' || p.role === 'editor') ?? mine[0])?.id ?? null);
  }, []);
  // Read from the server when this opens; its answer sets the state.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => void load(), [load]);

  if (projects === 'failed')
    return (
      <p role="alert">
        We could not load your projects.{' '}
        <button type="button" className={styles.more} onClick={() => void load()}>
          Try again
        </button>
      </p>
    );
  if (!projects) return <p role="status">Loading your shortlist...</p>;
  if (!picked) return <SavedProfessionals showEmpty />;
  return (
    <>
      {projects.length > 1 ? (
        <label className={styles.filter}>
          <span>Home project</span>
          <select value={picked} onChange={(e) => setPicked(e.target.value)}>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <ShortlistPanel key={picked} projectId={picked} consultation={consultation} />
    </>
  );
}
