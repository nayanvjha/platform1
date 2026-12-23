/**
 * UX-07: the record's words as this member should read them. While `mvx_project_words` is on, the
 * work between a homeowner and a professional is a job (the `*_JOB` sets); off, they are the words
 * the screens have always used.
 */
import { featureOn, useFeatures } from '@/lib/features';
import { useProjectWords } from '@/lib/project-words';
import { ACTIVITY, ACTIVITY_JOB } from './activity-copy';
import {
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
  needsSendDeclinedBody: 'Revise the quote and send a new version.',
  estimateVersion: (v: number) => `Quote, version ${v}`,
  noEstimate: 'No quote yet',
  noEstimateBody: (first: string) => `${first} has not sent a quote yet.`,
};
const QUOTE_ESTIMATE = {
  title: 'Quote',
  barTitle: (version: number, scope: string) => `Quote version ${version}, ${scope}`,
  recordSubject: (version: number, scope: string) => `Quote version ${version}, ${scope}`,
  approvalSubject: (title: string) => `Quote for ${title}`,
  acceptedTitle: 'Quote accepted',
  acceptedToast: 'Quote accepted',
};
const QUOTE_START = {
  menuSub: (first: string) => `A quote ${first} can accept, kept with this chat`,
  intro: (name: string) => `For ${name}. Nothing is shown until you send the first quote.`,
  create: 'Create and write the quote',
};

export function useRecordCopy() {
  const jobs = useProjectWords();
  const quotes = featureOn(useFeatures(), 'quotation_studio');
  return {
    jobs,
    ACTIVITY: jobs ? ACTIVITY_JOB : ACTIVITY,
    EDITOR: jobs ? EDITOR_JOB : EDITOR,
    ESTIMATE: { ...(jobs ? ESTIMATE_JOB : ESTIMATE), ...(quotes ? QUOTE_ESTIMATE : {}) },
    HOME_SCREEN: { ...(jobs ? HOME_SCREEN_JOB : HOME_SCREEN), ...(quotes ? QUOTE_HOME : {}) },
    LIST: jobs ? LIST_JOB : LIST,
    START: { ...(jobs ? START_JOB : START), ...(quotes ? QUOTE_START : {}) },
  };
}
