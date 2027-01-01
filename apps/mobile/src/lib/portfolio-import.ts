import {
  ImportableJobList,
  ImportableJobPhotoList,
  PortfolioImportResult,
  PortfolioJobFacts,
  type PortfolioConsentStage,
  type PortfolioImportInput,
  type PortfolioJobFactsPatch,
} from '@tatva/contracts';
import { api, ApiError } from './api';
import { featureState, type Features } from './features';

/**
 * HZ-04: import a finished Tatva job into the portfolio, and the job facts of a project (area,
 * budget band, scope, where its client's permission stands). Behind `mvx_portfolio_import`; every
 * route answers 404 while it is off. Publishing an imported project needs the client's permission
 * (`portfolio_consent`, which waits for counsel's wording).
 */
const enc = encodeURIComponent;
const PRO = '/professionals/me';
/** Existing screen ids (the ScreenId list is a contract): P-13 the manager, P-14 the editor. */
const SCREEN = { list: 'P-13', editor: 'P-14' } as const;

export function portfolioImportOn(f: Features): boolean {
  return featureState(f, 'mvx_portfolio_import') === 'on';
}

export const portfolioImportApi = {
  jobs: () =>
    api.request(`${PRO}/importable-jobs`, { schema: ImportableJobList, screenId: SCREEN.list }),
  photos: (jobId: string) =>
    api.request(`${PRO}/importable-jobs/${enc(jobId)}/photos`, {
      schema: ImportableJobPhotoList,
      screenId: SCREEN.list,
    }),
  import: (body: PortfolioImportInput) =>
    api.request(`${PRO}/portfolio-projects/import`, {
      method: 'POST',
      body,
      schema: PortfolioImportResult,
      screenId: SCREEN.list,
    }),
  facts: (id: string) =>
    api.request(`${PRO}/portfolio-projects/${enc(id)}/job-facts`, {
      schema: PortfolioJobFacts,
      screenId: SCREEN.editor,
    }),
  patchFacts: (id: string, body: PortfolioJobFactsPatch) =>
    api.request(`${PRO}/portfolio-projects/${enc(id)}/job-facts`, {
      method: 'PATCH',
      body,
      schema: PortfolioJobFacts,
      screenId: SCREEN.editor,
    }),
};

/** The words of the import flow and the job facts card. */
export const IMPORT_COPY = {
  addTitle: 'Add a project',
  addNew: 'Add new',
  addNewBody: 'Type in a project and add your own photos.',
  importRow: 'Import from a finished job',
  importRowBody: 'Use its photos and details. Your client is asked before it is shown.',
  pickJobTitle: 'Choose a finished job',
  pickJobIntro: 'Jobs that are handed over or closed. Each job can be imported once.',
  noJobsTitle: 'No finished jobs yet',
  noJobsBody: 'A job appears here once it is handed over or closed.',
  prosOnlyTitle: 'This page is for professionals',
  prosOnlyBody: 'You can import a finished job once you have a professional profile.',
  loadFailed: "Your jobs didn't load. Try again.",
  photosLoadFailed: "The photos didn't load. Try again.",
  pickPhotosTitle: 'Choose photos',
  pickPhotosIntro:
    'Pick the photos to show. Nothing is chosen for you, and your client sees exactly these.',
  noPhotos:
    'This job has no photos that can be shown, and a finished job takes no new ones. Choose "Add new" to show this work with your own photos.',
  counter: (n: number, of: number) => `${n} of ${of}`,
  titleLabel: 'Project title',
  importButton: (n: number) => (n === 1 ? 'Import 1 photo' : `Import ${n} photos`),
  importing: 'Importing',
  offline: 'Connect to the internet to import.',
  failed: "That didn't work. Try again.",
  alreadyImported: 'This job is already in your portfolio.',
  jobMeta: (city: string | null, closed: string | null, photos: number) =>
    [city, closed ? `Finished ${closed}` : null, photos === 1 ? '1 photo' : `${photos} photos`]
      .filter(Boolean)
      .join(' · '),
  photoLabel: (n: number, of: number, chosen: boolean) =>
    `Job photo ${n} of ${of}, ${chosen ? 'chosen' : 'not chosen'}`,
  factsTitle: 'Project facts',
  areaLabel: 'Area in square feet',
  areaHint: 'Between 50 and 100000',
  budgetLabel: 'Budget band',
  scopeLabel: 'Scope (up to 5)',
  save: 'Save facts',
  saved: 'Facts saved.',
  doneOnTatva: 'Done on Tatva',
  fromJob: (title: string) => `Imported from your job "${title}"`,
} as const;

/** Where the client's permission stands, in plain words, and whether publishing is possible. */
export const STAGE_COPY: Record<PortfolioConsentStage, { line: string; canPublish: boolean }> = {
  not_needed: { line: '', canPublish: true },
  not_asked: {
    line: 'Ask your client for permission before you publish.',
    canPublish: false,
  },
  waiting: { line: 'Waiting for the client.', canPublish: false },
  ready: { line: 'Ready to publish. Your client agreed.', canPublish: true },
  stale: {
    line: 'You changed this project after your client agreed. Ask again before you publish.',
    canPublish: false,
  },
  declined: { line: 'Your client did not allow this. It cannot be published.', canPublish: false },
  withdrawn: { line: 'Hidden: client withdrew consent.', canPublish: false },
};

/** The server's refusal of a publish for an imported project, in plain words. */
export const PUBLISH_REFUSED: Record<string, string> = {
  portfolio_consent_required: STAGE_COPY.not_asked.line,
  portfolio_consent_pending: 'Your client has not answered yet.',
  portfolio_consent_declined: STAGE_COPY.declined.line,
  portfolio_consent_revoked: STAGE_COPY.withdrawn.line,
  portfolio_consent_changed: STAGE_COPY.stale.line,
  wrong_job: 'Ask the client of the job this project was imported from.',
  job_already_imported: IMPORT_COPY.alreadyImported,
};

export function importRefusal(err: unknown): string | null {
  if (!(err instanceof ApiError) || err.code !== 'INVALID_STATE') return null;
  const rule = (err.details as { rule?: unknown } | undefined)?.rule;
  return typeof rule === 'string' ? (PUBLISH_REFUSED[rule] ?? null) : null;
}

/** "6 Dec 2026" for a closing date, in India time. */
export function shortDay(iso: string | null): string | null {
  if (!iso) return null;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));
}
