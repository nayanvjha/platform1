import { ResolvedProject, jobTitle, projectWord } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { api } from './api';
import { featureOn, useFeatures } from './features';
import { activeLocale } from './i18n';

/** UX-07: whether the app says Project for the home and Job for work with a professional. */
export const useProjectWords = (): boolean => featureOn(useFeatures(), 'mvx_project_words');

export const resolveProject = (id: string): Promise<ResolvedProject> =>
  api.request(`/resolve/project/${encodeURIComponent(id)}`, { schema: ResolvedProject });

/** The Project a Job is on, when this member may open it; null until known, or when they may not. */
export function useJobProject(jobId: string, enabled: boolean): string | null {
  const [found, setFound] = useState<{ job: string; project: string | null } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    resolveProject(jobId).then(
      (r) => live && setFound({ job: jobId, project: r.kind === 'job' ? r.project_id : null }),
      // Offline or refused: the breadcrumb still names the Project, it just does not open it.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [jobId, enabled]);
  return enabled && found?.job === jobId ? found.project : null;
}

const COPY = {
  en: {
    unlinked: 'Not linked to a project',
    link: 'Link to a project',
    open: (n: string) => `Open project ${n}`,
  },
  hi: {
    unlinked: 'किसी प्रोजेक्ट से नहीं जुड़ा',
    link: 'प्रोजेक्ट से जोड़ें',
    open: (n: string) => `प्रोजेक्ट ${n} खोलें`,
  },
};

export const jobWords = () => {
  const l = activeLocale() === 'hi' ? 'hi' : 'en';
  return {
    title: projectWord('job', l).singular,
    project: projectWord('project', l).singular,
    with: (name: string) => jobTitle(name, l),
    unlinked: COPY[l].unlinked,
    link: COPY[l].link,
    openProject: COPY[l].open,
  };
};
