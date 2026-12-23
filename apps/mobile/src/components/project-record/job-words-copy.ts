/**
 * UX-07: the record's words as this member should read them. While `mvx_project_words` is on, the
 * work between a homeowner and a professional is a job (the `*_JOB` sets); off, they are the words
 * the screens have always used.
 */
import { QUOTE_WORDS } from '@tatva/contracts';
import { featureOn, useFeatures } from '@/lib/features';
import { useProjectWords } from '@/lib/project-words';
import { ACTIVITY, ACTIVITY_JOB } from './activity-copy';
import {
  CHANGES,
  EDITOR,
  EDITOR_JOB,
  ESTIMATE,
  ESTIMATE_JOB,
  HOME_SCREEN,
  HOME_SCREEN_JOB,
  LIST,
  LIST_JOB,
  START,
  START_JOB,
} from './copy';

/** INT-05: while `quotation_studio` is on the document is a quote everywhere, never also an estimate. */
const QUOTE_HOME = {
  tabs: { ...HOME_SCREEN.tabs, estimate: 'Quote' },
  editEstimate: 'Revise the quote',
  writeEstimate: 'Write the quote',
  reviewEstimate: 'Review the quote',
  needsEstimateTitle: 'Quote to review',
  needsChangeTitle: (first: string) => `${first} changed the quote`,
  needsSendTitle: 'Write the quote',
  needsSendDeclinedBody: 'Revise the quote and send a new version.',
  estimateVersion: (v: number) => `Quote, version ${v}`,
  cancelBodyHome: (first: string) =>
    `${first} will be told. The job and its quotes stay in your records.`,
  noEstimate: 'No quote yet',
  noEstimateBody: (first: string) => `${first} has not sent a quote yet.`,
};
const QUOTE_ESTIMATE = {
  title: 'Quote',
  barTitle: (version: number, scope: string) => `Quote version ${version}, ${scope}`,
  recordSubject: (version: number, scope: string) => `Quote version ${version}, ${scope}`,
  notFoundTitle: 'This quote is not available',
  staleTitle: 'A newer quote arrived',
  seeNewest: 'See the newest quote',
  planChangedTitle: 'Plan changed since this quote',
  approvalSubject: (title: string) => `Quote for ${title}`,
  acceptedTitle: 'Quote accepted',
  acceptedToast: 'Quote accepted',
};
const QUOTE_CHANGES = {
  title: QUOTE_WORDS.changesTitle,
  earlierVersion: (v: number) => `Quote total, version ${v}`,
};
const QUOTE_START = {
  menuSub: (first: string) => `A quote ${first} can accept, kept with this chat`,
  intro: (name: string) => `For ${name}. Nothing is shown until you send the first quote.`,
  create: 'Create and write the quote',
};

const quoteActivity = (jobs: boolean) => ({
  filters: { ...(jobs ? ACTIVITY_JOB : ACTIVITY).filters, estimate: 'Quote' },
  emptyBody: 'Quotes, milestones, snags and handover appear here as they happen.',
});

/** The same words on the cards in the conversation. */
export const QUOTE_CARD = {
  review: 'Review the quote',
  edit: 'Revise the quote',
  sentMine: 'You sent a new quote',
  sent: (first: string) => `${first} sent a new quote`,
  acceptedMine: 'You accepted the quote',
  accepted: (first: string) => `${first} accepted the quote`,
  changeMine: 'You changed the quote',
  change: (first: string) => `${first} changed the quote`,
  totalLabel: 'Quote total',
};

export function useRecordCopy() {
  const jobs = useProjectWords();
  const quotes = featureOn(useFeatures(), 'quotation_studio');
  return {
    jobs,
    quotes,
    ACTIVITY: {
      ...(jobs ? ACTIVITY_JOB : ACTIVITY),
      ...(quotes ? quoteActivity(jobs) : {}),
    },
    CHANGES: { ...CHANGES, ...(quotes ? QUOTE_CHANGES : {}) },
    EDITOR: jobs ? EDITOR_JOB : EDITOR,
    ESTIMATE: { ...(jobs ? ESTIMATE_JOB : ESTIMATE), ...(quotes ? QUOTE_ESTIMATE : {}) },
    HOME_SCREEN: { ...(jobs ? HOME_SCREEN_JOB : HOME_SCREEN), ...(quotes ? QUOTE_HOME : {}) },
    LIST: jobs ? LIST_JOB : LIST,
    START: { ...(jobs ? START_JOB : START), ...(quotes ? QUOTE_START : {}) },
  };
}
