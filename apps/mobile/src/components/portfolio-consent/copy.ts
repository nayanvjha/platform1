import type { PortfolioConsentStatus } from '@tatva/contracts';
import { localised } from '@/lib/i18n';

/**
 * P2.6 design parity (screens 092 and 093): the words of the portfolio consent screens. The
 * agreement text itself comes from the server with its version (DRAFT, counsel has not read it),
 * so what was shown is what is recorded. Everything here waits on the same legal review: the
 * whole feature is behind `portfolio_consent`, off everywhere.
 */
export const CONSENT = {
  title: 'Portfolio request',
  from: (name: string) => `From ${name}`,
  heading: (name: string) => `${name} wants to show your project in their portfolio`,
  agreeingTo: 'What you are agreeing to',
  allow: 'Agree and allow',
  allowing: 'Allowing',
  deny: "Don't allow",
  withdraw: 'Withdraw permission',
  withdrawTitle: 'Withdraw permission?',
  withdrawBody: (name: string) =>
    `${name}'s portfolio stops showing this project straight away. They cannot show it again unless they ask and you agree.`,
  withdrawConfirm: 'Withdraw',
  withdrawCancel: 'Keep it',
  digital: 'The professional says these photos were digitally edited or generated.',
  offlineTitle: "You're offline.",
  offlineBody: 'You can read this request. Try again when connected.',
  offlineFoot: "You're offline. Try again when connected.",
  /** The phone is online, but the request could not be read again. */
  cachedTitle: "Couldn't refresh.",
  cachedBody: 'This is a saved copy of the request.',
  cachedFoot: 'Refresh this request to answer.',
  tryAgain: 'Try again',
  lastUpdated: (time: string) => `Last updated ${time}`,
  granted: (day: string) =>
    `You agreed on ${day}. Withdrawing hides it from their portfolio straight away.`,
  declined: (day: string) => `You did not allow this on ${day}.`,
  revoked: (day: string) => `You withdrew this on ${day}. It is hidden from their portfolio.`,
  cancelled: (name: string) => `${name} took this request back.`,
  changed: (name: string) =>
    `${name} changed this project after asking, so it can no longer be agreed to. They can ask again.`,
  gone: 'This project is no longer in their portfolio.',
  notFoundTitle: 'This request is not available',
  notFoundBody: 'It may have been taken back, or it was not sent to you.',
  failedTitle: "That didn't work.",
  failedBody: 'The request did not load. Check your connection and try again.',
  nothingLoaded: 'Nothing has loaded yet',
  nothingLoadedBody: 'Open this request again when you are connected.',
  refused: {
    wording_changed: 'The words of this agreement changed. Read them again before you answer.',
    not_pending: 'This request was already answered.',
    not_granted: 'There is no permission to withdraw.',
    account_not_active: 'Your account cannot agree to this right now.',
  } as Record<string, string>,
  photo: (n: number, of: number) => `Project photo ${n} of ${of}`,
} as const;

/** The homeowner's list (Privacy, "Portfolio requests"). */
export const REQUESTS = {
  title: 'Portfolio requests',
  empty: 'No portfolio requests',
  emptyBody: 'When a professional you worked with asks to show your project, it appears here.',
  failedBody: 'Your requests did not load. Try again.',
  untitled: 'A project no longer in their portfolio',
  status: {
    pending: 'Waiting for you',
    granted: 'Allowed',
    declined: 'Not allowed',
    revoked: 'Withdrawn',
    cancelled: 'Taken back',
  } as Record<PortfolioConsentStatus, string>,
  privacyGroup: 'Portfolios',
  privacyRow: 'Portfolio requests',
  privacyNote: 'Professionals you worked with can ask to show your project in their portfolio.',
} as const;

/** The professional's side, in the portfolio editor's preview step. */
export const ASK = {
  title: 'Client permission',
  intro: 'Ask the client of the job this project came from before you publish it.',
  ask: 'Ask your client',
  asking: 'Asking',
  choose: 'Choose the job this project came from',
  noJobs: 'No agreed jobs to ask about yet. Ask once a job is agreed.',
  cancel: 'Take back request',
  pending: (day: string) => `Asked on ${day}. Waiting for your client.`,
  granted: (day: string) => `Your client allowed this on ${day}.`,
  declined: 'Your client did not allow this. It cannot be published.',
  revoked: 'Your client withdrew permission. It is hidden and cannot be published.',
  changed: 'You changed this project after asking. Ask again before you publish.',
  offline: 'Connect to the internet to ask.',
  failed: "That didn't work. Try again.",
  refused: {
    images_not_ready: 'Every photo must finish its checks before you ask.',
    already_asked: 'You have already asked about this project.',
    homeowner_unavailable: 'This client cannot be asked.',
    project_not_started: 'Ask once the job is agreed.',
    too_many_requests: 'You have asked enough for today. Try again tomorrow.',
    already_answered: 'Your client has already answered.',
    declined_recently: 'Your client said no. You can ask again 30 days after that.',
  } as Record<string, string>,
} as const;

/**
 * P2.16 design parity (screen 094): provenance badges in the portfolio editor's preview. Each one
 * is read from the homeowner's real answer (P2.6), never asserted; behind the same switch.
 */
export const PROVENANCE = localised({
  en: {
    from: (title: string) => `From ${title}`,
    allowed: (day: string) => `Allowed by the homeowner on ${day}`,
    onlyYou:
      "Only you see where this project came from. Homeowners browsing your portfolio do not, and the homeowner's name and address are never shown.",
  },
} as const);
