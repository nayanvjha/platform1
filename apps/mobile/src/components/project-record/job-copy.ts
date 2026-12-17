/**
 * Copy for the job frame shared by the execution screens (design-parity R-01, reference screens
 * 095 to 105): the header, the tab strip and the screen-level offline lines. Same rules as `copy.ts`:
 * Tatva records what two people agreed and never holds, collects or releases money; sentence case;
 * no em dashes. `copy.test.ts` scans this file.
 */
import { dateInWords } from './milestone-copy';

export const JOB = {
  tabs: {
    needs: 'Needs you',
    milestones: 'Milestones',
    issues: 'Issues',
    handover: 'Handover',
    files: 'Files',
  },
  tabsLabel: 'Job sections',
  needsCount: (n: number) => `Needs you, ${n} waiting`,
  more: 'More',
  menuTitle: 'This job',
  menuActivity: 'Activity',
  menuHome: 'Job overview',
  agreedTotal: 'Agreed total',
  waitingForYou: (n: number) => `${n} waiting for you`,
  pillWaitingYou: 'Waiting for you',
  waitingFor: (n: number, first: string) => `${n} waiting for ${first}`,
  planned: (n: number) => `${n} planned`,
  inProgress: (n: number) => `${n} in progress`,
  done: (n: number) => `${n} confirmed`,
  submittedOn: (day: string) => `Submitted for confirmation on ${day}`,
  movedFrom: (from: string, to: string, reason: string | null | undefined) =>
    reason
      ? `Moved from ${short(from)} to ${short(to)}: ${reason}.`
      : `Moved from ${short(from)} to ${short(to)}.`,
  movedTimes: (moves: number, days: number) =>
    `Moved ${moves} ${moves === 1 ? 'time' : 'times'}, ${Math.abs(days)} ${Math.abs(days) === 1 ? 'day' : 'days'} in all.`,
  raiseIssue: 'Raise an issue',
  confirm: 'Confirm',
  needsConnection: 'Needs a connection.',
  offlineTitle: "You're offline.",
  offlineMilestones:
    'Try again when connected. You can still read the milestones that were loaded.',
  offlineHandover: 'Try again when connected. You can still read the handover that was loaded.',
  cancel: 'Cancel',
  workPhoto: (n: number, of: number) => `Work photo ${n} of ${of}`,
  offlineIssues: 'Try again when connected. You can still read the snags that were loaded.',
  snags: 'Snags',
  addSnag: 'Add snag',
  snagPhotos: (n: number) => `${n} ${n === 1 ? 'photo' : 'photos'}`,
  due: (date: string) => `Due ${dateInWords(date)}`,
  overdue: (days: number) => `Overdue by ${days} ${days === 1 ? 'day' : 'days'}`,
  you: 'You',
  loading: 'Loading the job',
};

/** "2026-12-12" to "12 Dec": the short form the moved line uses. */
function short(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${d} ${months[(m ?? 1) - 1]}`;
}
