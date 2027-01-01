/**
 * UX-07: the record's words as this member should read them. While `mvx_project_words` is on, the
 * work between a homeowner and a professional is a job (the `*_JOB` sets); off, they are the words
 * the screens have always used.
 */
import { QUOTE_WORDS } from '@tatva/contracts';
import { featureOn, useFeatures } from '@/lib/features';
import { useLocale } from '@/lib/i18n';
import { useProjectWords } from '@/lib/project-words';
import { catalogued, t } from '@/lib/t';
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
const QUOTE_HOME = catalogued({
  editEstimate: 'quote.revise',
  writeEstimate: 'quote.write',
  reviewEstimate: 'quote.review',
  needsEstimateTitle: 'quote.to_review',
  needsChangeTitle: (first: string) => t('quote.changed_by', { first }),
  needsSendTitle: 'quote.write',
  needsSendDeclinedBody: 'quote.declined_body',
  estimateVersion: (v: number) => t('quote.version', { v }),
  cancelBodyHome: (first: string) => t('quote.cancel_body', { first }),
  noEstimate: 'quote.none',
  noEstimateBody: (first: string) => t('quote.none_body', { first }),
});
const quoteHome = () => ({
  ...QUOTE_HOME,
  tabs: { ...HOME_SCREEN.tabs, estimate: t('quote.name') },
});
const QUOTE_ESTIMATE = catalogued({
  title: 'quote.name',
  barTitle: (version: number, scope: string) => t('quote.version_scope', { version, scope }),
  recordSubject: (version: number, scope: string) => t('quote.version_scope', { version, scope }),
  notFoundTitle: 'quote.not_found',
  staleTitle: 'quote.newer',
  seeNewest: 'quote.see_newest',
  planChangedTitle: 'quote.plan_changed',
  approvalSubject: (title: string) => t('quote.for', { title }),
  acceptedTitle: 'quote.accepted',
  acceptedToast: 'quote.accepted',
});
const QUOTE_CHANGES = {
  title: QUOTE_WORDS.changesTitle,
  earlierVersion: (v: number) => t('quote.total_version', { v }),
};
const QUOTE_START = catalogued({
  menuSub: (first: string) => t('quote.start.menu', { first }),
  intro: (name: string) => t('quote.start.intro', { name }),
  create: 'quote.create',
});

const quoteActivity = (jobs: boolean) => ({
  filters: { ...(jobs ? ACTIVITY_JOB : ACTIVITY).filters, estimate: t('quote.name') },
  emptyBody: t('quote.activity_empty'),
});

/** The same words on the cards in the conversation. */
export const QUOTE_CARD = catalogued({
  review: 'quote.review',
  edit: 'quote.revise',
  sentMine: 'quote.sent_mine',
  sent: (first: string) => t('quote.sent_by', { first }),
  acceptedMine: 'quote.accepted_mine',
  accepted: (first: string) => t('quote.accepted_by', { first }),
  changeMine: 'quote.changed_mine',
  change: (first: string) => t('quote.changed_by', { first }),
  totalLabel: 'quote.total',
});

export function useRecordCopy() {
  useLocale();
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
    HOME_SCREEN: { ...(jobs ? HOME_SCREEN_JOB : HOME_SCREEN), ...(quotes ? quoteHome() : {}) },
    LIST: jobs ? LIST_JOB : LIST,
    START: { ...(jobs ? START_JOB : START), ...(quotes ? QUOTE_START : {}) },
  };
}
