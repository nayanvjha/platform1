import {
  type ConfirmDatesBody,
  HomeProjectList,
  BrainPanel,
  EstimateExport,
  JobQuoteCompare,
  ProfessionalExtrasSelf,
  ProjectJourney,
  ProQuoteList,
  QuoteDocument,
  QuoteDraft,
  QuoteProfile,
  QuoteShareCreated,
  RateLibrary,
  RateNodeCreated,
  StartChecklist,
  type DraftFeeOption,
  type JourneyStageKey,
  type ProjectRef,
  type QuoteDraftBody,
  type QuoteProfilePut,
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
  /** The homeowner's own projects a job can go on, archived ones left out. */
  projects: () =>
    api.request('/home-projects?limit=50', { schema: HomeProjectList, screenId: 'PR-01' }),
  linkProject: (jobId: string, homeProjectId: string) =>
    api.request(`/projects/${enc(jobId)}/start-checklist/project`, {
      method: 'POST',
      body: { home_project_id: homeProjectId },
      schema: StartChecklist,
      screenId: 'PR-01',
    }),
  confirmDates: (jobId: string, milestones: ConfirmDatesBody['milestones']) =>
    api.request(`/projects/${enc(jobId)}/start-checklist/dates`, {
      method: 'POST',
      body: { milestones },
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

const draftPath = (jobId: string) => `/projects/${enc(jobId)}/estimates/draft`;
const PRO = { screenId: 'PR-11' } as const;

/** INT-05: the professional's side. The send itself is `projectRecordApi.send`, as before. */
export const proQuoteApi = {
  list: () => api.request('/pro/quotes', { schema: ProQuoteList, ...PRO }),
  profile: () => api.request('/pro/quote-profile', { schema: QuoteProfile, ...PRO }),
  saveProfile: (body: QuoteProfilePut) =>
    api.request('/pro/quote-profile', { method: 'PUT', body, schema: QuoteProfile, ...PRO }),
  /** The logo on the professional's own profile, which a quote may print. */
  extras: () => api.request('/professionals/me/extras', { schema: ProfessionalExtrasSelf, ...PRO }),
  rates: () => api.request('/pro/rate-library', { schema: RateLibrary, ...PRO }),
  addRate: (kind: 'types' | 'rooms' | 'items', body: object) =>
    api.request(`/pro/rate-library/${kind}`, {
      method: 'POST',
      body,
      schema: RateNodeCreated,
      ...PRO,
    }),
  changeRate: (kind: 'types' | 'rooms' | 'items', id: string, body: object) =>
    api.request(`/pro/rate-library/${kind}/${enc(id)}`, {
      method: 'PATCH',
      body,
      schema: RateNodeCreated,
      ...PRO,
    }),
  draft: (jobId: string) =>
    api.request(`${draftPath(jobId)}/priced`, { schema: QuoteDraft, ...PRO }),
  /** The lines, then the fee options: together they are the draft. */
  saveDraft: async (jobId: string, body: QuoteDraftBody, options: DraftFeeOption[]) => {
    await api.request(`${draftPath(jobId)}/priced`, {
      method: 'PUT',
      body,
      schema: QuoteDocument,
      ...PRO,
    });
    return api.request(`${draftPath(jobId)}/fee-options`, {
      method: 'PUT',
      body: { options },
      schema: QuoteDocument,
      ...PRO,
    });
  },
  share: (jobId: string, version: number) =>
    api.request(`/projects/${enc(jobId)}/estimates/${version}/shares`, {
      method: 'POST',
      body: {},
      schema: QuoteShareCreated,
      screenId: 'PR-02',
    }),
  /** The PDF is made in the background; its short-lived link, or null when it did not come. */
  pdf: async (jobId: string, version: number, pauseMs = 2_000): Promise<string | null> => {
    const base = `/projects/${enc(jobId)}/estimates/${version}/exports`;
    const read = { schema: EstimateExport, screenId: 'PR-02' } as const;
    let made = await api.request(base, { method: 'POST', ...read });
    for (let i = 0; i < 20; i += 1) {
      if (made.status === 'ready') return made.url;
      if (made.status === 'failed') return null;
      await new Promise((done) => setTimeout(done, pauseMs));
      made = await api.request(`${base}/${enc(made.id)}`, read);
    }
    return null;
  },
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
