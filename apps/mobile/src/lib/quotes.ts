import {
  BrainPanel,
  JobQuoteCompare,
  ProjectJourney,
  QuoteDocument,
  StartChecklist,
  type JourneyStageKey,
  type ProjectRef,
  type ResolvePanelConflict,
} from '@tatva/contracts';
import { api } from './api';
import { jobHref, projectHref } from './project-routes';

const enc = encodeURIComponent;

/** INT-05 to INT-07: the quote document, comparing, the start of a job, the journey and the panel. */
export const quoteApi = {
  document: (jobId: string, version: number) =>
    api.request(`/projects/${enc(jobId)}/estimates/${version}/document`, {
      schema: QuoteDocument,
      screenId: 'PR-02',
    }),
  compare: (projectId: string, jobIds: readonly string[]) =>
    api.request(
      `/home-projects/${enc(projectId)}/quotes/compare?job_ids=${jobIds.map(enc).join(',')}`,
      { schema: JobQuoteCompare, screenId: 'PR-02' },
    ),
  checklist: (jobId: string) =>
    api.request(`/projects/${enc(jobId)}/start-checklist`, {
      schema: StartChecklist,
      screenId: 'PR-01',
    }),
  hideChecklist: (jobId: string) =>
    api.request(`/projects/${enc(jobId)}/start-checklist/dismiss`, {
      method: 'POST',
      body: {},
      schema: StartChecklist,
      screenId: 'PR-01',
    }),
};

export const journeyApi = {
  read: (projectId: string) =>
    api.request(`/home-projects/${enc(projectId)}/journey`, {
      schema: ProjectJourney,
      screenId: 'HP-02',
    }),
  mark: (projectId: string, key: JourneyStageKey, needed: boolean) =>
    api.request(
      `/home-projects/${enc(projectId)}/journey/stages/${key}/${needed ? 'unskip' : 'skip'}`,
      { method: 'POST', body: {}, schema: ProjectJourney, screenId: 'HP-02' },
    ),
  panel: (projectId: string) =>
    api.request(`/home-projects/${enc(projectId)}/brain-panel`, {
      schema: BrainPanel,
      screenId: 'HP-02',
    }),
  resolve: (projectId: string, body: ResolvePanelConflict) =>
    api.request(`/home-projects/${enc(projectId)}/brain-panel/resolve`, {
      method: 'POST',
      body,
      schema: BrainPanel,
      screenId: 'HP-02',
    }),
};

/** Where a record opens on the phone; null for the brief, which opens on the hub itself. */
export function refHref(ref: ProjectRef, projectId: string): string | null {
  switch (ref.kind) {
    case 'brief':
    case 'requirements':
      return null;
    case 'board':
      return ref.id ? `/boards/${enc(ref.id)}` : projectHref(projectId, { view: 'files' });
    case 'plan':
      return ref.id ? `/plans/${enc(ref.id)}` : '/plans';
    case 'plans':
      return '/plans';
    case 'job':
    case 'quote':
      return ref.id ? jobHref(ref.id) : null;
    case 'approvals':
      return '/approvals';
    case 'professionals':
      return `/home-projects/shortlist?project=${enc(projectId)}`;
    case 'ideas':
    case 'boards':
    case 'concepts':
      return projectHref(projectId, { view: 'files' });
    case 'memory':
      return '/ai/workspace';
  }
}
