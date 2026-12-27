import {
  JOB_START_WORDS,
  SITE_VISIT_STEP_PREFIX,
  type IssueStatus,
  type Milestone,
  type MilestoneOwner,
  type MilestoneOwnerRef,
  type MilestoneStatus,
  type ProjectActivityItem,
  type ProjectEventKind,
  type ProjectRef,
  type ProjectSide,
} from '@tatva/contracts';
import { WORKSPACE_PATH } from '@/components/ai-workspace/paths';

/** INT-06 (`mvx_job_start`): the job's page on the web, with the phone's own words. */
export const HUB = {
  tabsLabel: 'Parts of this job',
  tabs: {
    milestones: 'Milestones',
    issues: 'Issues',
    documents: 'Documents',
    activity: 'Activity',
  },
  noMilestones: 'No milestones yet. They come from the quote when it is accepted.',
  noIssues: 'No issues on this job.',
  noActivity: 'Nothing has happened here yet.',
  condition: 'Agreed condition',
  photos: (n: number) => (n === 0 ? 'No photos yet' : `${n} ${n === 1 ? 'photo' : 'photos'}`),
  photoAlt: (n: number, title: string, caption: string | null) =>
    caption ?? `Photo ${n} of ${title}`,
  checking: 'Photo being checked',
  add: 'Add photos',
  addHelp: 'Up to 10 at a time, 10 MB each. JPEG, PNG or WebP.',
  adding: (n: number, of: number) => `Adding photo ${n} of ${of}`,
  added: (n: number) => `${n} ${n === 1 ? 'photo' : 'photos'} added.`,
  tooMany: 'Choose 10 photos or fewer.',
  tooLarge: (name: string) => `${name} is larger than 10 MB.`,
  wrongType: (name: string) => `${name} is not a JPEG, PNG or WebP picture.`,
  notAdded: (names: string) => `These were not added: ${names}. Choose them again.`,
  // INT-06 FR-9: the handover list and its photos are kept on the phone; never a payment.
  allConfirmed: 'Every milestone is confirmed. Start the handover in the Tatva app.',
  start: 'Start this milestone',
  submit: 'Submit for confirmation',
  submitNote: 'Note for your client (optional)',
  more: 'Show more',
  moved: (from: string, to: string, why: string) => `Moved from ${from} to ${to}: ${why}`,
  // QA-05: who looks after a milestone; it is not part of what was agreed.
  owner: 'Who looks after it',
  ownerHelp: 'You can both see this and change it. It does not change what you agreed.',
  ownerNone: 'Nobody yet',
  ownerYou: 'You',
  ownerHidden: 'Someone on the home project',
  ownerChoose: 'Choose a person',
  ownerChange: 'Change the person',
  ownerSave: 'Save',
  ownerCancel: 'Keep as it is',
  ownerSaved: 'Saved.',
  ownerLeft: 'That person is no longer on this project. Choose someone else.',
  ownerStale: 'This milestone changed meanwhile. It now shows what is current.',
  ownerFailed: 'That did not go through. Try again.',
  ownersFailed: 'The list of people did not load. Try again.',
  phoneOnly: 'Reminders are for your phone. Turn them on in the Tatva app.',
} as const;

export const MILESTONE_WORD: Record<MilestoneStatus, string> = {
  planned: 'Planned',
  in_progress: 'In progress',
  submitted: 'Waiting for you to confirm',
  confirmed: 'Confirmed',
  issue_raised: 'Issue raised',
  withdrawn: 'Withdrawn',
};
export const milestoneWord = (m: Pick<Milestone, 'status'>, mine: boolean) =>
  m.status === 'submitted' && !mine ? 'Submitted' : MILESTONE_WORD[m.status];

/** Who looks after it, from the reader's side. */
export function ownerWord(owner: MilestoneOwner | null, mine: ProjectSide): string {
  if (owner === null) return HUB.ownerNone;
  if (owner.ref === mine) return HUB.ownerYou;
  return owner.name ?? HUB.ownerHidden;
}
export const ownerRole = (ref: MilestoneOwnerRef) =>
  ref === 'homeowner'
    ? 'Homeowner'
    : ref === 'professional'
      ? 'Professional on this job'
      : 'On the home project';

export const ISSUE_WORD: Record<IssueStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  fixed: 'Fixed, waiting to be accepted',
  accepted: 'Accepted',
  reopened: 'Reopened',
};

export const PHOTOS_AT_ONCE = 10;
export const PHOTO_BYTES_MAX = 10 * 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** What is wrong with the chosen files, in words; null when they can all be sent. */
export function photosProblem(files: readonly Pick<File, 'name' | 'size' | 'type'>[]) {
  if (files.length > PHOTOS_AT_ONCE) return HUB.tooMany;
  for (const f of files) {
    if (!PHOTO_TYPES.includes(f.type)) return HUB.wrongType(f.name);
    if (f.size > PHOTO_BYTES_MAX) return HUB.tooLarge(f.name);
  }
  return null;
}

/** A project step's title holds 120 characters; the note is what is left after its first words. */
export const VISIT_NOTE_MAX = 120 - SITE_VISIT_STEP_PREFIX.length;

const milestoneOf = (i: ProjectActivityItem) => i.milestone?.title || 'a milestone';
const issueOf = (i: ProjectActivityItem) => i.issue?.title || 'an issue';
const versionOf = (i: ProjectActivityItem) => (i.version ? `, version ${i.version}` : '');

const WHAT: Record<ProjectEventKind, (i: ProjectActivityItem) => string> = {
  project_updated: () => 'updated the job',
  project_proposed: (i) => `sent the first quote${versionOf(i)}`,
  estimate_sent: (i) => `sent a new quote${versionOf(i)}`,
  change_sent: (i) => `sent a change to the agreed quote${versionOf(i)}`,
  estimate_accepted: (i) => `accepted the quote${versionOf(i)}`,
  change_accepted: (i) => `accepted the change${versionOf(i)}`,
  estimate_declined: (i) => `declined the quote${versionOf(i)}`,
  project_cancelled: () => 'cancelled the job',
  milestone_started: (i) => `started ${milestoneOf(i)}`,
  milestone_submitted: (i) => `marked ${milestoneOf(i)} as done`,
  milestone_date_moved: (i) => `moved the date of ${milestoneOf(i)}`,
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
  project_closed: () => 'closed the job',
};

/** One row in words. The weekly line is counted from the job's records; nobody wrote it. */
export function activityLine(i: ProjectActivityItem): string {
  if (i.summary) return `${JOB_START_WORDS.weeklySource}: ${i.summary}`;
  const who = !i.actor
    ? 'Someone'
    : i.actor.is_me
      ? 'You'
      : i.actor.display_name.trim().split(/\s+/)[0] || 'Someone';
  return `${who} ${WHAT[i.kind](i)}`;
}

/** Where a record opens on the web; null when it has no page of its own. */
export function refWebHref(ref: ProjectRef, projectId: string): string | null {
  const home = `/projects/${encodeURIComponent(projectId)}`;
  switch (ref.kind) {
    case 'job':
    case 'quote':
      return ref.id ? `${home}/jobs/${encodeURIComponent(ref.id)}` : `${home}#jobs-title`;
    case 'brief':
      return `${home}#brief-title`;
    case 'requirements':
      return `${home}#requirements-title`;
    case 'approvals':
      return `${home}#approvals-title`;
    case 'professionals':
      return `${home}#jobs-title`;
    case 'plan':
    case 'plans':
    case 'ideas':
    case 'boards':
    case 'board':
    case 'concepts':
      return `${home}#assets-title`;
    case 'memory':
      // As on the phone: "What Tatva remembers" is read, and removed, beside each design's chat.
      return WORKSPACE_PATH;
  }
}
