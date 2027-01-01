import { catalogued, t } from '@/lib/t';

/**
 * Copy for agreed milestones (Scenario 2 W4.04, PR-2): PR-04 timeline, PR-04a milestone, PR-12 update,
 * and the milestone parts of PR-02 and PR-11. Rules as `copy.ts` (33-PROJECT-RECORD/02 section 3): a
 * milestone records what two people agreed; an amount reads "Agreed amount" and is a figure written
 * down, never a payment. Dates are written in words; a status is always written, never shown by
 * colour alone. Sentence case. `copy.test.ts` scans this file.
 */

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/**
 * The short month a written date uses: "12 Dec 2026". Every reference PNG in the design-parity set
 * writes dates this way and none spells the month out, so this is the record's date form, not one
 * screen's preference (DEV-02, narrowed 14 Dec 2026). The month picker below keeps the full names.
 */
// Three letters for every month: "June" and "July" are four letters, so a length test left them
// written out while the rest abbreviated. "May" is three letters already and is unchanged.
const SHORT_MONTHS = MONTHS.map((m) => m.slice(0, 3));

/** "12 Dec 2026" from "2026-12-12"; the text as given when it is not a calendar date. */
export function dateInWords(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const month = SHORT_MONTHS[Number(m[2]) - 1];
  return month ? `${Number(m[3])} ${month} ${m[1]}` : iso;
}

export const MONTH_NAMES = MONTHS;

const count = (n: number) => (n === 1 ? 'one' : 'many');

/** The words of the shared pages, looked up on each read so the Language row changes them. */
const WORDS = catalogued({
  title: 'job.hub.milestones',
  detailTitle: 'job.subject.milestone',
  needsTitle: 'job.hub.milestone_needs',
  needsBody: (first: string, title: string) => t('job.hub.milestone_needs_body', { first, title }),
  needsAction: 'job.hub.milestone_see',
  tab: 'job.hub.milestones',
  open: 'job.milestone.open',
  openSub: 'job.hub.milestones_sub',
  emptyTitle: 'job.milestone.empty_title',
  emptyBodyHome: (first: string) => t('job.milestone.empty_home', { first }),
  emptyBodyPro: 'job.milestone.empty_pro',
  loading: 'job.milestone.loading',
  failedTitle: 'job.milestone.failed_title',
  failedBody: 'job.approvals.failed_body',
  notFoundTitle: 'job.milestone.not_found_title',
  notFoundBody: 'job.milestone.not_found_body',
  frozen: 'job.hub.frozen',
  frozenBody: 'job.milestone.frozen_body',
  closed: 'job.milestone.closed',
  handover: 'job.milestone.handover',
  status: {
    planned: 'job.milestone.status_planned',
    in_progress: 'job.milestone.status_in_progress',
    submitted: 'job.milestone.status_submitted',
    submittedHome: 'job.milestone.status_submitted_home',
    submittedPro: (first: string) => t('job.milestone.status_submitted_pro', { first }),
    confirmed: 'job.decision.confirmed',
    issue_raised: 'job.milestone.status_issue',
    withdrawn: 'job.decision.withdrawn',
  },
  planned: (date: string) => t('job.milestone.planned_on', { date: dateInWords(date) }),
  current: (date: string) => t('job.milestone.current_on', { date: dateInWords(date) }),
  slip: (moves: number, d: number) => {
    if (d === 0) return t(`job.milestone.slip_same_${count(moves)}`, { moves });
    const days = Math.abs(d);
    const way = d > 0 ? 'later' : 'earlier';
    const unit = days === 1 ? 'day' : 'days';
    return t(`job.milestone.slip_${count(moves)}_${unit}_${way}`, { moves, days });
  },
  photos: (n: number) =>
    n === 0 ? t('job.milestone.no_photos') : t(`job.work.photo_${count(n)}`, { n }),
  condition: 'job.milestone.condition',
  conditionNone: 'job.milestone.condition_none',
  agreedAmount: 'job.milestone.agreed_amount',
  stage: (n: number) => t('job.milestone.stage', { n }),
  // QA-05: who looks after a milestone. It is not part of what was agreed.
  ownerTitle: 'job.milestone.owner_title',
  ownerHelp: 'job.milestone.owner_help',
  ownerNone: 'job.milestone.owner_none',
  ownerYou: 'job.work.you',
  ownerHidden: 'job.milestone.owner_hidden',
  ownerHomeowner: 'job.milestone.owner_homeowner',
  ownerPro: 'job.milestone.owner_pro',
  ownerOnProject: 'job.milestone.owner_on_project',
  ownerChoose: 'job.milestone.owner_choose',
  ownerChange: 'job.milestone.owner_change',
  ownerSaved: 'job.milestone.owner_saved',
  ownerLeft: 'job.milestone.owner_left',
  ownersFailed: 'job.milestone.owners_failed',
  ownersFailedBody: 'job.approvals.failed_body',
  ownerLine: (who: string) =>
    t('job.milestone.owner_line', {
      who: /^(You|Someone on the home project)$/.test(who) ? who.toLowerCase() : who,
    }),
  // PR-04a
  photosTitle: 'job.work.photos',
  photoChecking: 'job.work.photo_checking',
  photoBy: (who: string) => t('job.milestone.photo_by', { who: who === 'You' ? 'you' : who }),
  byYou: 'job.milestone.by_you',
  formerMember: 'job.milestone.former_member',
  noteTitle: 'job.milestone.note',
  historyTitle: 'job.milestone.history_title',
  historyNone: 'job.milestone.history_none',
  moved: (from: string, to: string, reason: string) =>
    t('job.milestone.history_moved', { from: dateInWords(from), to: dateInWords(to), reason }),
  movedOn: (day: string) => t('job.milestone.recorded', { day }),
  confirm: 'job.milestone.confirm',
  confirmTitle: 'job.milestone.confirm_title',
  approvalSubject: (title: string) => t('job.subject.milestone_named', { title }),
  confirming: 'job.milestone.confirming',
  notYet: 'job.milestone.not_yet',
  confirmedToast: 'job.milestone.confirmed_toast',
  confirmedOn: (day: string) => t('job.milestone.confirmed_on', { day }),
  submittedOn: (day: string) => t('job.milestone.submitted_on', { day }),
  startedOn: (day: string) => t('job.milestone.started_on', { day }),
  // PR-12
  start: 'job.milestone.start',
  startedToast: 'job.milestone.started_toast',
  addPhoto: 'job.milestone.add_photo',
  addPhotoTitle: 'job.milestone.add_photo_title',
  takePhoto: 'job.work.take_photo',
  choosePhoto: 'job.work.choose_photo',
  caption: 'job.milestone.caption',
  captionHint: 'job.milestone.caption_hint',
  sendPhoto: 'job.milestone.send_photo',
  sendingPhoto: 'job.milestone.sending_photo',
  photoAdded: 'job.milestone.photo_added',
  photoFailed: 'job.milestone.photo_failed',
  photosDenied: 'job.work.photos_denied',
  submit: 'job.milestone.submit',
  submitTitle: 'job.milestone.submit_title',
  submitBody: (first: string, photos: number) =>
    photos > 0
      ? t('job.milestone.submit_body_photos', { first })
      : t('job.milestone.submit_body', { first }),
  note: 'job.milestone.note_optional',
  noteHint: 'job.milestone.note_hint',
  submitting: 'job.milestone.submitting',
  submittedToast: (first: string) => t('job.milestone.submitted_toast', { first }),
  move: 'job.milestone.move',
  moveTitle: 'job.milestone.move_title',
  moveBody: (first: string) => t('job.milestone.move_body', { first }),
  newDate: 'job.milestone.new_date',
  reason: 'job.work.reason',
  reasonHint: 'job.milestone.reason_hint',
  reasonHelp: 'job.work.reason_help',
  reasonShort: 'job.work.reason_short',
  sameDate: 'job.milestone.same_date',
  moving: 'job.milestone.moving',
  movedToast: 'job.milestone.moved_toast',
  remind: (first: string) => t('job.hub.remind', { first }),
  reminded: (first: string) => t('job.hub.reminded', { first }),
  keep: 'job.work.keep',
  // Errors
  stateChanged: 'job.milestone.state_changed',
  rateLimited: 'job.milestone.rate_limited',
  blocked: 'job.work.blocked',
  failed: 'job.work.failed',
  offline: 'job.work.offline_changes',
  // Date field
  day: 'job.milestone.day',
  month: 'job.milestone.month',
  year: 'job.milestone.year',
  dateError: 'job.milestone.date_error',
  datePreview: (date: string) => t('job.milestone.date_preview', { date: dateInWords(date) }),
  // PR-02 and PR-04
  section: 'job.hub.milestones',
  add: 'job.milestone.add',
});

/** The professional's builder (PR-11), and the money note: English for now. */
const ENGLISH = {
  agreedAmountNote: 'A figure you both agreed. Tatva does not collect or hold money.',
  sectionHelp: (first: string) =>
    `Stages ${first} confirms as the work goes. Optional. Kept in date order.`,
  edit: 'Edit milestone',
  remove: 'Remove milestone',
  save: 'Save milestone',
  fieldTitle: 'What is done at this stage',
  fieldTitleHint: 'Kitchen cabinets installed',
  fieldTitleNeeded: 'Say what this stage is.',
  fieldDate: 'Planned date',
  fieldCondition: 'Agreed condition (optional)',
  fieldConditionHint: 'For example, all shutters aligned and handles fitted',
  fieldAmount: 'Agreed amount in rupees (optional)',
  fieldAmountHelp: 'A figure you both agree for this stage. Leave empty for none.',
  fieldAmountError: 'Enter the amount in rupees, for example 40,000.',
  datePast: 'Pick today or a later date.',
  overTotal: 'The agreed amounts add up to more than the quote total. Lower one to send.',
  outOfOrder: 'Keep the planned dates in order to send.',
  fixMilestones: 'Fix the milestones to send',
  datePastSend: 'A planned date is before today. Edit that milestone to today or later to send.',
  listed: (n: number) => `${n} ${n === 1 ? 'milestone' : 'milestones'}`,
};

export const MILESTONE = Object.defineProperties(
  WORDS,
  Object.getOwnPropertyDescriptors(ENGLISH),
) as typeof WORDS & Readonly<typeof ENGLISH>;
