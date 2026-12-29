import type { PortfolioConsentStage } from '@tatva/contracts';

/**
 * HZ-04 on the web: the words of the import flow, the same as the phone's. A project imported from
 * a job publishes only while that job's homeowner has agreed (`portfolio_consent`, which waits for
 * counsel's wording; the agreement text itself always comes from the server, never from here).
 */
export const IMPORT_COPY = {
  title: 'Import a finished job',
  intro: 'Use a finished job and its photos. Your client is asked before it is shown.',
  notAvailable: 'Importing a finished job is not open yet.',
  signIn: 'Sign in as a professional to import a job.',
  pickJobTitle: 'Choose a finished job',
  pickJobIntro: 'Jobs that are handed over or closed. Each job can be imported once.',
  noJobsTitle: 'No finished jobs yet',
  noJobsBody: 'A job appears here once it is handed over or closed.',
  loadFailed: "Your jobs didn't load. Try again.",
  photosLoadFailed: "The photos didn't load. Try again.",
  pickPhotosTitle: 'Choose photos',
  pickPhotosIntro:
    'Pick the photos to show. Nothing is chosen for you, and your client sees exactly these.',
  noPhotos:
    'This job has no photos that can be shown, and a finished job takes no new ones. You can add this work with your own photos in the Tatva app.',
  titleLabel: 'Project title',
  failed: "That didn't work. Try again.",
  alreadyImported: 'This job is already in your portfolio.',
  factsTitle: 'Project facts',
  areaLabel: 'Area in square feet',
  areaHint: 'Between 50 and 100000',
  budgetLabel: 'Budget band',
  scopeLabel: 'Scope (up to 5)',
  save: 'Save facts',
  saved: 'Facts saved.',
  doneOnTatva: 'Done on Tatva',
  askClient: 'Ask client for permission',
  asked: 'Asked. Waiting for the client.',
  importedTitle: 'Imported as a draft',
  importedBody:
    'Your draft is in your portfolio. Add the facts below, then ask your client for permission. You can publish once they agree.',
  mineTitle: 'Projects you imported',
  publish: 'Publish',
  publishing: 'Publishing',
  published: 'Published. Clients see it once your profile is listed.',
  photosChecking: 'Tatva is still checking the photos. Publish once they are ready.',
  publishWait: 'You can publish once your client agrees.',
  statusWord: {
    draft: 'Draft',
    published: 'Published',
    hidden: 'Hidden',
    held_for_review: 'Being checked by Tatva',
  },
  back: 'Back',
  counter: (n: number, of: number) => `${n} of ${of} chosen`,
  importButton: (n: number) => (n === 1 ? 'Import 1 photo' : `Import ${n} photos`),
  chooseFirst: 'Choose photos first',
  jobMeta: (city: string | null, closed: string | null, photos: number) =>
    [city, closed ? `Finished ${closed}` : null, photos === 1 ? '1 photo' : `${photos} photos`]
      .filter(Boolean)
      .join(' · '),
  photoLabel: (n: number, of: number) => `Job photo ${n} of ${of}`,
} as const;

export const STAGE_LINE: Record<PortfolioConsentStage, string> = {
  not_needed: '',
  not_asked: 'Ask your client for permission before you publish.',
  waiting: 'Waiting for the client.',
  ready: 'Ready to publish. Your client agreed.',
  stale: 'You changed this project after your client agreed. Ask again before you publish.',
  declined: 'Your client did not allow this. It cannot be published.',
  withdrawn: 'Hidden: client withdrew consent.',
};

/** Refusals of the import and ask routes, by the server's rule name, in plain words. */
export const REFUSED: Record<string, string> = {
  job_already_imported: IMPORT_COPY.alreadyImported,
  wrong_job: 'Ask the client of the job this project was imported from.',
  images_not_ready: 'Every photo must finish its checks before you ask.',
  already_asked: 'You have already asked about this project.',
  homeowner_unavailable: 'This client cannot be asked.',
  project_not_started: 'Ask once the job is agreed.',
  too_many_requests: 'You have asked enough for today. Try again tomorrow.',
  already_answered: 'Your client has already answered.',
  declined_recently: 'Your client said no. You can ask again 30 days after that.',
  portfolio_consent_required: STAGE_LINE.not_asked,
  portfolio_consent_pending: STAGE_LINE.waiting,
  portfolio_consent_declined: STAGE_LINE.declined,
  portfolio_consent_revoked: STAGE_LINE.withdrawn,
  portfolio_consent_changed: STAGE_LINE.stale,
};

/** The words for a refused call: its rule if we know it, else a plain failure line. */
export function refusalWords(details: Record<string, unknown>): string {
  // 422 CANNOT_PUBLISH carries `reasons`; the one an imported project can meet is unchecked photos.
  if (Array.isArray(details.reasons) && details.reasons.includes('IMAGES_NOT_READY'))
    return IMPORT_COPY.photosChecking;
  const rule = details.rule;
  return (typeof rule === 'string' ? REFUSED[rule] : undefined) ?? IMPORT_COPY.failed;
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

/** The homeowner side: the list and the answer, in plain words. */
export const REQUESTS_COPY = {
  title: 'Portfolio requests',
  intro: 'Professionals you worked with can ask to show a project of yours in their portfolio.',
  empty: 'No portfolio requests',
  emptyBody: 'When a professional you worked with asks to show your project, it appears here.',
  failed: 'Your requests did not load. Try again.',
  notAvailable: 'Portfolio requests are not open yet.',
  signIn: 'Sign in to see your portfolio requests.',
  review: 'Review',
  agree: 'Agree and allow',
  decline: 'Do not allow',
  withdraw: 'Withdraw permission',
  cannotAnswer: 'This project changed after it was asked about, so it cannot be agreed to now.',
  agreementTitle: 'What you are agreeing to',
  photoLabel: (n: number, of: number) => `Project photo ${n} of ${of}`,
  digital: 'The professional says these photos were digitally edited or generated.',
  status: {
    pending: 'Waiting for you',
    granted: 'You agreed',
    declined: 'You declined',
    revoked: 'You withdrew',
    cancelled: 'Taken back',
  } as const,
  refused: {
    wording_changed: 'The words of this agreement changed. Read them again before you answer.',
    content_changed: 'This project changed. Open the request again.',
    not_pending: 'This request was already answered.',
    not_granted: 'There is no permission to withdraw.',
    account_not_active: 'Your account cannot agree to this right now.',
  } as Record<string, string>,
} as const;
