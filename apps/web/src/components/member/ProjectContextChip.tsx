'use client';

import { ProjectContext } from '@tatva/contracts';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import styles from './project-context-chip.module.css';

/**
 * INT-01 FR-5 on the web: the project a tool saves into, named with its city, and a way back to it.
 * The web tools already have a project picker, so this only follows the picker's choice, and says
 * "Open" because the picker beside it already shows the name. Drawn only
 * while `mvx_project_context` is on: the page asks for it, so with the switch off nothing is read.
 */
export function ProjectContextChip({ projectId }: { projectId: string | null }) {
  const [read, setRead] = useState<{ id: string; context: ProjectContext | null } | null>(null);
  useEffect(() => {
    if (!projectId) return;
    const ctl = new AbortController();
    void memberFetch(
      `/home-projects/${encodeURIComponent(projectId)}/context?for=self`,
      ProjectContext,
      { signal: ctl.signal },
    ).then((r) => {
      if (!ctl.signal.aborted) setRead({ id: projectId, context: r.ok ? r.data : null });
    });
    return () => ctl.abort();
  }, [projectId]);

  // The answer for a project picked before is never shown under the new one.
  if (!projectId || read?.id !== projectId) return null;
  if (!read.context)
    return (
      <p className={styles.note} role="status">
        Project unavailable
      </p>
    );
  const { project, place } = read.context;
  const name = place?.city ? `${project.name}, ${place.city}` : project.name;
  return (
    <Link
      href={`/projects/${encodeURIComponent(projectId)}`}
      className={styles.chip}
      data-testid="project-context-chip"
    >
      Open {name}
    </Link>
  );
}
