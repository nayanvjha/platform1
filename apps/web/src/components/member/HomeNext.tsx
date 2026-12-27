'use client';

import { CREATE } from '@tatva/contracts/copy/create';
import { HOME } from '@tatva/contracts/copy/home';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import { useEffect, useState } from 'react';
import { latestProject, type LatestWebProject } from '@/lib/latest-project';
import type { ProjectTools } from '@/lib/next-step-web';
import { ProjectNext } from './ProjectNext';
import { StartProject } from './StartProject';
import styles from './projects.module.css';

/**
 * UX-08 FR-4 (UX-04 on the phone): one next step on Home, for the project the member had open last,
 * else the one that changed last. With no project yet, the step is to start one. The page draws it
 * only while `mvx_home_next_step` is on. Its button is the quiet one when Home already leads with
 * its filled action.
 */
export function HomeNext({
  tools,
  lastProject,
  quiet,
}: {
  tools: ProjectTools;
  lastProject: boolean;
  quiet: boolean;
}) {
  const [project, setProject] = useState<LatestWebProject | null | 'loading' | 'failed'>('loading');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    void latestProject(lastProject).then((p) => {
      if (live) setProject(p === undefined ? 'failed' : p);
    });
    return () => {
      live = false;
    };
  }, [lastProject, tick]);
  // The rest of Home says that it is loading; this joins it when it is known.
  if (project === 'loading') return null;
  if (project === 'failed')
    return (
      <ErrorPanel
        title={HOME['home.next.failed'].en}
        line={HOME['home.next.work_safe'].en}
        onRetry={() => {
          setProject('loading');
          setTick((n) => n + 1);
        }}
      />
    );
  if (project)
    return (
      <ProjectNext
        key={project.id}
        projectId={project.id}
        project={project.name}
        tools={tools}
        quiet={quiet}
      />
    );
  return (
    <section className={styles.next} aria-labelledby="first-title" data-testid="home-first-project">
      <p className={`t-eyebrow ${styles.eyebrow}`}>Next</p>
      <h2 id="first-title" className="t-title-2">
        {HOME['home.next.first_title'].en}
      </h2>
      <p className={styles.muted}>{CREATE['create.start_project.body'].en}</p>
      <div className={styles.nextActions}>
        <StartProject
          label={CREATE['create.start_project.title'].en}
          variant={quiet ? 'secondary' : 'primary'}
        />
      </div>
    </section>
  );
}
