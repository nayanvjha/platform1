import { localised } from '@/lib/i18n';

/** SMC-16 Community tab words. Hindi needs a native speaker's review before it is switched on. */
export const COMMUNITY = localised({
  en: {
    title: 'Community',
    /** UX-02 FR-5: says what the tab holds, so it does not promise more. */
    line: 'Verified professionals and their homes',
    professionals: 'Professionals',
    projects: 'Projects',
    projectsHeading: 'Real homes by verified professionals',
    loading: 'Loading projects',
    emptyTitle: 'No projects published yet',
    emptyBody: 'Projects appear here when a verified professional publishes their work.',
    failedTitle: "Projects didn't load",
    failedBody: 'Check your connection and try again.',
    by: (name: string) => `by ${name}`,
  },
});
