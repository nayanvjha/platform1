'use client';

import { useEffect, useState } from 'react';
import { ChooseProject, ProjectContextChip } from '@/components/member/ProjectContextChip';
import { useProjectRead } from '@/lib/project-context';
import styles from '../studio.module.css';
import { readPreferred, rememberUploadProject } from './UploadToProject';

export const PLAN_START_PROJECT_COPY = {
  region: 'Project for this plan',
  chosen: 'A plan you upload is offered for this project when you save it.',
} as const;

const keep = (project: string | null) => {
  try {
    rememberUploadProject(project);
  } catch {
    // Without session storage the choice lasts as long as this page.
  }
};

/**
 * INT-01 FR-5 on the plan start: the project an uploaded plan will be saved to, or "Choose a
 * project". The choice is the one the save panel already starts with (`UploadToProject`), so
 * nothing is written here. For a signed-in member, while `mvx_project_context` and the upload
 * switch are on.
 */
export function PlanStartProject() {
  const [project, setProject] = useState<string | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const asked = q.get('project');
    if (asked) keep(asked);
    // The project hub's "Upload a plan" starts afresh; otherwise the last choice in this tab stands.
    // It lives in the browser only, so it arrives after the first paint.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProject(asked || q.get('upload') !== '1' ? readPreferred() : null);
  }, []);
  // Deleted, or another member's from earlier in this tab: it is not promised, and can be replaced.
  const gone = useProjectRead(project).status === 'unavailable';
  return (
    <div role="group" aria-label={PLAN_START_PROJECT_COPY.region} data-testid="plan-start-project">
      <ProjectContextChip projectId={project} />
      {project && !gone ? (
        <p className={styles.caption}>{PLAN_START_PROJECT_COPY.chosen}</p>
      ) : (
        <ChooseProject
          onPick={(p) => {
            keep(p.id);
            setProject(p.id);
          }}
        />
      )}
    </div>
  );
}
