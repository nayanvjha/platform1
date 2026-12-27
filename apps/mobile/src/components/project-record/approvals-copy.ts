import type { ApprovalInboxHistoryItem, ApprovalInboxItem } from '@tatva/contracts';
import { catalogued, t } from '@/lib/t';

/**
 * Design parity P2.17 (screen 073): copy for the approvals inbox. The project record's rules apply
 * (D-PR1-23, scanned by `copy.test.ts`): Tatva records what two people agreed and never holds,
 * collects or releases money; amounts read "Estimate total"; sentence case; no em dashes. The money
 * line keeps the fixed accept line's sentence verbatim.
 */
export const APPROVALS = catalogued({
  title: 'job.approvals.title',
  subtitle: (side: 'homeowner' | 'professional') =>
    side === 'homeowner'
      ? t('job.approvals.subtitle_homeowner')
      : t('job.approvals.subtitle_professional'),
  moneyLine: 'job.approvals.money_line',
  waiting: 'job.approvals.waiting',
  open: 'job.approvals.open',
  history: 'job.approvals.history',
  waitingEmpty: 'job.approvals.waiting_empty',
  openEmpty: 'job.approvals.open_empty',
  historyEmpty: 'job.approvals.history_empty',
  review: 'job.approvals.review',
  openAction: 'job.approvals.open_action',
  pillWaiting: 'job.approvals.waiting',
  pillWaitingOn: (first: string) => t('job.approvals.waiting_on', { first }),
  estimateTitle: (job: string, v: number, change: boolean) =>
    change
      ? t('job.approvals.quote_title_changed', { job, v })
      : t('job.approvals.quote_title', { job, v }),
  milestoneTitle: (milestone: string, job: string) =>
    t('job.approvals.milestone_title', { milestone, job }),
  estimateSub: (name: string, day: string, mine: boolean) =>
    mine
      ? t('job.approvals.quote_mine', { name, day })
      : t('job.approvals.quote_theirs', { name, day }),
  milestoneSub: (name: string, day: string, mine: boolean) =>
    mine
      ? t('job.approvals.milestone_mine', { name, day })
      : t('job.approvals.milestone_theirs', { name, day }),
  handoverTitle: (job: string) => t('job.approvals.handover_title', { job }),
  handoverSub: (name: string, day: string, mine: boolean) =>
    mine
      ? t('job.approvals.handover_mine', { name, day })
      : t('job.approvals.handover_theirs', { name, day }),
  total: (amount: string) => t('job.approvals.total', { amount }),
  decided: (word: string, name: string, role: string, day: string) =>
    t('job.approvals.decided', { word, name, role, day }),
  role: {
    homeowner: 'job.approvals.role_homeowner',
    professional: 'job.approvals.role_professional',
  },
  emptyTitle: 'job.approvals.empty_title',
  emptyBody: 'job.approvals.empty_body',
  emptyBodyPro: 'job.approvals.empty_body_pro',
  offTitle: 'job.approvals.off_title',
  offBody: 'job.approvals.off_body',
  failedTitle: 'job.approvals.failed_title',
  failedBody: 'job.approvals.failed_body',
  offlineTitle: 'job.approvals.offline_title',
  cachedTitle: 'job.approvals.cached_title',
  lastUpdated: (time: string) => t('job.approvals.last_updated', { time }),
  tryAgain: 'job.approvals.try_again',
  nothingLoaded: 'job.approvals.nothing_loaded',
  nothingLoadedBody: 'job.approvals.nothing_loaded_body',
  offlineAction: 'job.approvals.offline_action',
  entry: 'job.approvals.title',
  entrySub: 'job.approvals.entry_sub',
});

/** The decision as a word, in the subject's own terms (an estimate is accepted, a milestone confirmed). */
export const DECISION_WORD = catalogued({
  estimate: {
    approved: 'job.decision.accepted',
    rejected: 'job.decision.declined',
    withdrawn: 'job.decision.withdrawn',
  },
  milestone: {
    approved: 'job.decision.confirmed',
    rejected: 'job.decision.not_confirmed',
    withdrawn: 'job.decision.withdrawn',
  },
  handover: {
    approved: 'job.decision.accepted',
    rejected: 'job.decision.not_accepted',
    withdrawn: 'job.decision.withdrawn',
  },
  other: {
    approved: 'job.decision.approved',
    rejected: 'job.decision.rejected',
    withdrawn: 'job.decision.withdrawn',
  },
});

/** What a recorded decision was about, from its kind, version and name. */
export const HISTORY_SUBJECT = {
  estimate: (v: number) => t('job.subject.quote', { v }),
  milestone: (title: string | null) =>
    title ? t('job.subject.milestone_named', { title }) : t('job.subject.milestone'),
  handover: () => t('job.subject.handover'),
  plan_version: (v: number, title: string | null) =>
    title ? t('job.subject.plan_named', { title, v }) : t('job.subject.plan', { v }),
  design_version: (v: number, title: string | null) =>
    title ? t('job.subject.design_named', { title, v }) : t('job.subject.design', { v }),
  drawing_issue: (v: number) => t('job.subject.drawings', { v }),
  sample: () => t('job.subject.sample'),
  plan_quote: (v: number) => t('job.subject.plan_quote', { v }),
  execution: (v: number) => t('job.subject.execution', { v }),
  redesign: (v: number) => t('job.subject.redesign', { v }),
};

export function historyTitle(r: ApprovalInboxHistoryItem): string {
  const v = r.subject_version;
  const s = HISTORY_SUBJECT;
  switch (r.subject_kind) {
    case 'estimate':
      return s.estimate(v);
    case 'milestone':
      return s.milestone(r.title);
    case 'handover':
      return s.handover();
    case 'plan_version':
      return s.plan_version(v, r.title);
    case 'design_version':
      return s.design_version(v, r.title);
    case 'drawing_issue':
      return s.drawing_issue(v);
    case 'sample':
      return s.sample();
    case 'plan_quote':
      return s.plan_quote(v);
    case 'execution':
      return s.execution(v);
    case 'redesign':
      return s.redesign(v);
  }
}

export function decisionWord(r: ApprovalInboxHistoryItem): string {
  const table =
    r.subject_kind === 'estimate' || r.subject_kind === 'milestone' || r.subject_kind === 'handover'
      ? DECISION_WORD[r.subject_kind]
      : DECISION_WORD.other;
  return table[r.decision];
}

export function itemTitle(i: ApprovalInboxItem): string {
  if (i.kind === 'handover') return APPROVALS.handoverTitle(i.job_title);
  return i.kind === 'estimate'
    ? APPROVALS.estimateTitle(i.job_title, i.version, i.change)
    : APPROVALS.milestoneTitle(i.milestone_title ?? '', i.job_title);
}
