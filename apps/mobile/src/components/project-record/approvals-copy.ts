import type { ApprovalInboxHistoryItem, ApprovalInboxItem } from '@tatva/contracts';
import { localised } from '@/lib/i18n';

/**
 * Design parity P2.17 (screen 073): copy for the approvals inbox. The project record's rules apply
 * (D-PR1-23, scanned by `copy.test.ts`): Tatva records what two people agreed and never holds,
 * collects or releases money; amounts read "Estimate total"; sentence case; no em dashes. The money
 * line keeps the fixed accept line's sentence verbatim.
 */
export const APPROVALS = localised({
  en: {
    title: 'Approvals',
    subtitle: (side: 'homeowner' | 'professional') =>
      side === 'homeowner'
        ? 'Across all your projects, as homeowner'
        : 'Across all your jobs, as professional',
    moneyLine:
      "Estimate totals are the professional's own figures, shown as sent. Tatva does not collect, hold or release money.",
    waiting: 'Waiting for you',
    open: 'Open requests',
    history: 'History',
    waitingEmpty: 'Nothing is waiting for you.',
    openEmpty: 'Nothing you sent is waiting on a client.',
    historyEmpty: 'No decisions recorded yet.',
    review: 'Review',
    openAction: 'Open',
    pillWaiting: 'Waiting for you',
    pillWaitingOn: (first: string) => `Waiting for ${first}`,
    estimateTitle: (job: string, v: number, change: boolean) =>
      change ? `Changed estimate for ${job}, version ${v}` : `Estimate for ${job}, version ${v}`,
    milestoneTitle: (milestone: string, job: string) => `${milestone}, ${job}`,
    estimateSub: (name: string, day: string, mine: boolean) =>
      mine ? `Sent to ${name} ${day}` : `${name}, sent ${day}`,
    milestoneSub: (name: string, day: string, mine: boolean) =>
      mine ? `Submitted to ${name} ${day}` : `${name} asks you to confirm, ${day}`,
    handoverTitle: (job: string) => `Handover of ${job}`,
    handoverSub: (name: string, day: string, mine: boolean) =>
      mine ? `Asked ${name} to accept ${day}` : `${name} asks you to accept, ${day}`,
    total: (amount: string) => `Estimate total ${amount}`,
    decided: (word: string, name: string, role: string, day: string) =>
      `${word} by ${name}, ${role}, ${day}`,
    role: { homeowner: 'homeowner', professional: 'professional' },
    emptyTitle: 'Nothing to approve',
    emptyBody:
      'When a professional sends you an estimate or asks you to confirm a milestone or accept a handover, it shows here.',
    emptyBodyPro:
      'Estimates you send and milestones you submit show here until your client answers.',
    offTitle: 'Approvals are not available yet',
    offBody: 'This part of Tatva is not switched on for your account yet.',
    failedTitle: 'Approvals could not load',
    failedBody: 'Check your connection and try again.',
    offlineTitle: 'You are offline',
    cachedTitle: 'Showing your last saved copy',
    lastUpdated: (time: string) => `Last updated ${time}`,
    tryAgain: 'Try again',
    nothingLoaded: 'Nothing has loaded yet',
    nothingLoadedBody: 'Connect to the internet to see your approvals.',
    offlineAction: 'Connect to the internet to open this.',
    entry: 'Approvals',
    entrySub: 'What waits for a decision, across all your projects',
  } as const,
});

/** The decision as a word, in the subject's own terms (an estimate is accepted, a milestone confirmed). */
export const DECISION_WORD = localised({
  en: {
    estimate: { approved: 'Accepted', rejected: 'Declined', withdrawn: 'Withdrawn' },
    milestone: { approved: 'Confirmed', rejected: 'Not confirmed', withdrawn: 'Withdrawn' },
    handover: { approved: 'Accepted', rejected: 'Not accepted', withdrawn: 'Withdrawn' },
    other: { approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn' },
  } as const,
});

/** What a recorded decision was about, from its kind, version and name. */
export const HISTORY_SUBJECT = localised({
  en: {
    estimate: (v: number) => `Estimate version ${v}`,
    milestone: (title: string | null) => (title ? `Milestone: ${title}` : 'Milestone'),
    handover: () => 'Handover',
    plan_version: (v: number, title: string | null) =>
      title ? `Plan ${title}, version ${v}` : `Plan, version ${v}`,
    design_version: (v: number, title: string | null) =>
      title ? `Design ${title}, version ${v}` : `Design, version ${v}`,
    drawing_issue: (v: number) => `Drawings, version ${v}`,
    sample: () => 'Material sample',
    plan_quote: (v: number) => `Plan quote, version ${v}`,
    execution: (v: number) => `Go-ahead for work, version ${v}`,
    redesign: (v: number) => `Room redesign, version ${v}`,
  } as const,
});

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
