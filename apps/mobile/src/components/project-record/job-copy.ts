/**
 * Copy for the job frame shared by the execution screens (design-parity R-01, reference screens
 * 095 to 105): the header, the tab strip and the screen-level offline lines. Same rules as `copy.ts`:
 * Tatva records what two people agreed and never holds, collects or releases money; sentence case;
 * no em dashes. `copy.test.ts` scans this file.
 */
import { catalogued, t } from '@/lib/t';
import { dateInWords } from './milestone-copy';

const count = (n: number) => (n === 1 ? 'one' : 'many');

export const JOB = catalogued({
  tabs: {
    needs: 'job.work.needs_you',
    milestones: 'job.hub.milestones',
    issues: 'job.work.issues',
    handover: 'job.hub.handover',
    files: 'job.hub.files',
  },
  tabsLabel: 'job.work.sections',
  needsCount: (n: number) => t('job.work.needs_count', { n }),
  more: 'job.work.more',
  menuTitle: 'job.work.this_job',
  menuActivity: 'job.hub.activity',
  menuHome: 'job.work.overview',
  agreedTotal: 'job.work.agreed_total',
  waitingForYou: (n: number) => t('job.work.waiting_for_you', { n }),
  pillWaitingYou: 'job.approvals.waiting',
  waitingFor: (n: number, first: string) => t('job.work.waiting_for', { n, first }),
  planned: (n: number) => t('job.work.planned', { n }),
  inProgress: (n: number) => t('job.work.in_progress', { n }),
  done: (n: number) => t('job.work.confirmed', { n }),
  submittedOn: (day: string) => t('job.work.submitted_on', { day }),
  movedFrom: (from: string, to: string, reason: string | null | undefined) =>
    reason
      ? t('job.work.moved_why', { from: short(from), to: short(to), reason })
      : t('job.work.moved', { from: short(from), to: short(to) }),
  movedTimes: (moves: number, days: number) => {
    const d = Math.abs(days);
    const times = moves === 1 ? 'once' : 'times';
    return t(`job.work.moved_${times}_${d === 1 ? 'day' : 'days'}`, { n: moves, days: d });
  },
  raiseIssue: 'job.work.raise_issue',
  confirm: 'job.work.confirm',
  needsConnection: 'job.work.needs_connection',
  offlineTitle: 'job.work.offline_title',
  offlineMilestones: 'job.work.offline_milestones',
  offlineHandover: 'job.work.offline_handover',
  cancel: 'job.work.cancel',
  workPhoto: (n: number, of: number) => t('job.work.work_photo', { n, of }),
  offlineIssues: 'job.work.offline_snags',
  snags: 'job.work.snags',
  addSnag: 'job.work.add_snag',
  snagPhotos: (n: number) => t(`job.work.photo_${count(n)}`, { n }),
  due: (date: string) => t('job.work.due', { date: dateInWords(date) }),
  overdue: (days: number) => t(`job.work.overdue_${count(days)}`, { n: days }),
  you: 'job.work.you',
  loading: 'job.work.loading',
});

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
