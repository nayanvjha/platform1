import {
  JOB_START_WORDS,
  type ProjectActivityGroup,
  type ProjectActivityItem,
  type ProjectEventKind,
} from '@tatva/contracts';
import type { IconName } from '@tatva/icons/native';
import { firstOf, shortDay } from '@/lib/project-record';
import { reworded, t } from '@/lib/t';

/**
 * Design parity P2.4 (screens 026 and 028): the words of the job's Activity screen. Every row is
 * written from the allowlisted fields of `ProjectActivityItem` only (P0.2, ACTIVITY.md): no free
 * text, and raw status values (`from`, `to`) are never shown to a person.
 */
export const ACTIVITY = {
  title: 'Activity',
  get open() {
    return t('job.hub.activity');
  },
  openSub: 'Everything that has happened on this project',
  filterAll: 'All',
  filters: {
    estimate: 'Quote',
    milestone: 'Milestones',
    issue: 'Snags',
    handover: 'Handover',
    project: 'Project',
  } satisfies Record<ProjectActivityGroup, string>,
  showMore: 'Show more',
  moreFailed: 'More activity could not load. Try again.',
  moreOffline: 'Connect to load more.',
  empty: 'Nothing has happened here yet.',
  emptyBody: 'Quotes, milestones, snags and handover appear here as they happen.',
  emptyFilter: 'Nothing of this kind in what has loaded.',
  offlineTitle: "You're offline.",
  cachedTitle: "Couldn't refresh.",
  tryAgain: 'Try again',
  lastUpdated: (time: string) => `Last updated ${time}`,
  offlineEmptyBanner: 'Activity will load when you are connected.',
  nothingLoaded: 'Nothing has loaded yet.',
  nothingLoadedBody: 'Open this page again once you are connected.',
  backToProject: 'Back to the project',
  notFoundTitle: 'This activity is not available',
  failedTitle: 'Activity could not load',
  failedBody: 'Check your connection and try again.',
  systemName: 'Tatva',
} as const;

/** UX-07: while `mvx_project_words` is on, the work between the two people is a job. */
export const ACTIVITY_JOB = reworded(ACTIVITY, {
  get openSub() {
    return t('job.hub.activity_sub');
  },
  filters: { ...ACTIVITY.filters, project: 'Job' },
  backToProject: 'Back to the job',
});

/** The row icon per kind, from the existing icon set. */
export const ACTIVITY_ICON: Record<ProjectEventKind, IconName> = {
  project_updated: 'edit',
  project_proposed: 'estimate',
  estimate_sent: 'send',
  change_sent: 'swap',
  estimate_accepted: 'check',
  change_accepted: 'check',
  estimate_declined: 'close',
  project_cancelled: 'status-cancelled',
  milestone_started: 'schedule',
  milestone_submitted: 'checklist',
  milestone_date_moved: 'schedule',
  milestone_confirmed: 'status-success',
  evidence_added: 'camera',
  issue_raised: 'repair',
  milestone_issue_raised: 'repair',
  issue_updated: 'repair',
  issue_fixed: 'check',
  issue_accepted: 'status-success',
  issue_reopened: 'refresh',
  handover_requested: 'door',
  handover_line_checked: 'checklist',
  handover_withdrawn: 'undo',
  handover_returned: 'door',
  project_closed: 'door',
};

const PROJECT_FIELD: Record<string, string> = {
  created: 'started the project',
  title: 'renamed the project',
  board: 'changed the project board',
  design: 'linked a design',
  estimate_filled_from_plan: 'filled the draft quote from the plan',
  estimate_recalculated_from_plan: 'updated the draft quote from the plan',
};

/** Who did it: "You", the first name, or "Someone" (the system or a person no longer on the job). */
export function actorOf(item: ProjectActivityItem): string {
  if (!item.actor) return 'Someone';
  return item.actor.is_me ? 'You' : firstOf(item.actor.display_name);
}

const milestoneOf = (i: ProjectActivityItem) => i.milestone?.title || 'a milestone';
const issueOf = (i: ProjectActivityItem) => i.issue?.title || 'a snag';
const versionOf = (i: ProjectActivityItem) => (i.version ? `, version ${i.version}` : '');

function projectUpdated(i: ProjectActivityItem): string {
  const first = i.fields[0];
  if (first === 'design')
    return i.version ? `linked a design, version ${i.version}` : 'removed the linked design';
  if (i.fields.length > 1 && i.fields.every((f) => f === 'title' || f === 'board'))
    return 'renamed the project and changed its board';
  return (first && PROJECT_FIELD[first]) || 'updated the project';
}

/** What happened, after the actor ("accepted estimate, version 2"). */
const WHAT: Record<ProjectEventKind, (i: ProjectActivityItem) => string> = {
  project_updated: projectUpdated,
  project_proposed: (i) => `sent the first quote${versionOf(i)}`,
  estimate_sent: (i) => `sent a new quote${versionOf(i)}`,
  change_sent: (i) => `sent a change to the agreed quote${versionOf(i)}`,
  estimate_accepted: (i) => `accepted the quote${versionOf(i)}`,
  change_accepted: (i) => `accepted the change${versionOf(i)}`,
  estimate_declined: (i) => `declined the quote${versionOf(i)}`,
  project_cancelled: () => 'cancelled the project',
  milestone_started: (i) => `started ${milestoneOf(i)}`,
  milestone_submitted: (i) => `marked ${milestoneOf(i)} as done`,
  milestone_date_moved: (i) =>
    i.from_date && i.to_date
      ? `moved ${milestoneOf(i)} from ${shortDay(i.from_date)} to ${shortDay(i.to_date)}`
      : `moved the date of ${milestoneOf(i)}`,
  milestone_confirmed: (i) => `confirmed ${milestoneOf(i)}`,
  evidence_added: (i) => (i.milestone ? `added a photo to ${milestoneOf(i)}` : 'added a photo'),
  issue_raised: (i) => `raised ${issueOf(i)}`,
  milestone_issue_raised: (i) => `raised ${issueOf(i)} on ${milestoneOf(i)}`,
  issue_updated: (i) => `updated ${issueOf(i)}`,
  issue_fixed: (i) => `marked ${issueOf(i)} as fixed`,
  issue_accepted: (i) => `accepted the fix for ${issueOf(i)}`,
  issue_reopened: (i) => `reopened ${issueOf(i)}`,
  handover_requested: () => 'asked for handover',
  handover_line_checked: () => 'checked a handover item',
  handover_withdrawn: () => 'withdrew the handover request',
  handover_returned: (i) => `sent the handover back with ${issueOf(i)}`,
  project_closed: () => 'closed the project',
};

const QUOTE_KINDS: ReadonlySet<ProjectEventKind> = new Set([
  'project_proposed',
  'estimate_sent',
  'change_sent',
  'estimate_accepted',
  'estimate_declined',
]);

/** The row's sentence: "Ankit sent a new estimate, version 2". */
export function activityText(item: ProjectActivityItem, jobs = false, quotes = false): string {
  // INT-06: the weekly line, counted from the job's records. Nobody wrote it.
  if (item.summary) return `${JOB_START_WORDS.weeklySource}: ${item.summary}`;
  // Only the fixed words change: a milestone or snag title a person typed is left as it is.
  const own = item.kind === 'project_cancelled' || item.kind === 'project_closed';
  const word = (text: string) =>
    jobs && (own || item.kind === 'project_updated') ? text.replace(/\bproject\b/, 'job') : text;
  if (item.kind === 'project_cancelled' && !item.actor) return word('The project was cancelled');
  // INT-05: one word for the document everywhere while `quotation_studio` is on.
  const what = WHAT[item.kind](item);
  const named = QUOTE_KINDS.has(item.kind) && quotes ? what.replace(/\bestimate\b/, 'quote') : what;
  return word(`${actorOf(item)} ${named}`);
}
