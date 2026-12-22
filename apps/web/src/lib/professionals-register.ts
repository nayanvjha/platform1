import type {
  AdminListingBlocker,
  AdminProfessionalRecord,
  AdminProfessionalStage,
  ProfileMinimumCode,
  RevocationReasonCode,
} from '@tatva/contracts';
import { dateTime, REASON_WORD } from './operations';

/** Words for the staff register of professionals (TATVA-DOCS/51-PROFESSIONAL-MARKETPLACE). */

export const STAGE_WORD: Record<AdminProfessionalStage, string> = {
  incomplete: 'Incomplete',
  pending: 'Pending',
  under_review: 'Under review',
  corrections: 'Corrections',
  approved: 'Approved',
  live: 'Live',
  hidden: 'Hidden',
  rejected: 'Rejected',
  suspended: 'Suspended',
};
/** The tabs in the order a professional moves through them. */
export const STAGES = Object.keys(STAGE_WORD) as AdminProfessionalStage[];

export const STAGE_PILL: Record<
  AdminProfessionalStage,
  {
    tone: 'success' | 'warning' | 'danger' | 'neutral';
    icon:
      | 'status-success'
      | 'status-pending'
      | 'status-attention'
      | 'status-blocked'
      | 'status-not-started';
  }
> = {
  incomplete: { tone: 'neutral', icon: 'status-not-started' },
  pending: { tone: 'warning', icon: 'status-pending' },
  under_review: { tone: 'warning', icon: 'status-pending' },
  corrections: { tone: 'warning', icon: 'status-attention' },
  approved: { tone: 'success', icon: 'status-success' },
  live: { tone: 'success', icon: 'status-success' },
  hidden: { tone: 'neutral', icon: 'status-not-started' },
  rejected: { tone: 'danger', icon: 'status-blocked' },
  suspended: { tone: 'danger', icon: 'status-blocked' },
};

export const BLOCKER_LINE: Record<AdminListingBlocker, string> = {
  account_suspended: 'The account is suspended.',
  account_closing: 'The person asked for their account to be deleted.',
  account_not_active: 'The account is not active.',
  not_submitted: 'Documents have not been sent for verification.',
  waiting_for_review: 'Verification is waiting for a decision.',
  corrections_needed: 'Corrections were asked for and have not arrived.',
  rejected: 'Verification was rejected.',
  verification_suspended: 'Verification is suspended.',
  listing_hidden: 'Staff hid the listing.',
  no_active_category: 'None of their trades is active.',
};

/** The reasons a suspension may name; "no violation" style codes make no sense here. */
export const REVOCATION_OPTIONS: RevocationReasonCode[] = [
  'fraud_suspected',
  'fake_identity',
  'abuse',
  'spam',
  'copyright_repeat',
  'verification_revoked',
  'other',
];
export const reasonLabel = (code: string) => {
  const word = REASON_WORD[code] ?? code;
  return word.charAt(0).toUpperCase() + word.slice(1);
};

const ACTION_LINE: Record<string, string> = {
  'professional.create': 'Registered as a professional',
  'professional.update': 'Edited the profile',
  'professional.categories_update': 'Changed trades',
  'professional.services_update': 'Changed services',
  'professional.localities_update': 'Changed service areas',
  'professional.logo_update': 'Changed the logo',
  'professional.qualifications_update': 'Changed qualifications',
  'professional.rates_update': 'Changed typical prices',
  'professional.qualification_check': 'Marked a qualification as checked',
  'professional.qualification_uncheck': 'Removed the check from a qualification',
  'professional.coa_check': 'Checked the Council of Architecture register',
  'professional.note_add': 'Added an internal note',
  'professional.listing_hide': 'Hid the listing',
  'professional.listing_show': 'Showed the listing',
  'professional.publishing_suspend': 'Paused publishing',
  'professional.publishing_reinstate': 'Restored publishing',
  'verification.submit': 'Sent documents for verification',
  'verification.resubmit': 'Sent corrections',
  'verification.change_submitted': 'Asked for a change to be reviewed',
  'verification.document_decide': 'Decided a document',
  'verification.reference_update': 'Recorded a reference call',
  'verification.revoke': 'Suspended verification',
  'verification.reinstate': 'Reinstated verification',
  'user.suspend': 'Suspended the account',
  'user.reinstate': 'Reinstated the account',
  'user.sessions_revoke': 'Signed the account out everywhere',
};

/** An action with no words yet is shown readably, never dropped: this is the record of what happened. */
export const actionLine = (action: string) =>
  ACTION_LINE[action] ?? action.replace(/[._]/g, ' ').replace(/^./, (c) => c.toUpperCase());

export function historyRow(h: AdminProfessionalRecord['history'][number]) {
  const who =
    h.actor === 'staff' ? (h.staff_name ?? 'Staff') : h.actor === 'member' ? 'The member' : 'Tatva';
  return {
    line: `${actionLine(h.action)} · ${who} · ${dateTime(h.created_at)}`,
    detail: h.reason ?? undefined,
  };
}

export const CASE_STATUS_WORD: Record<AdminProfessionalRecord['cases'][number]['status'], string> =
  {
    pending: 'Pending',
    needs_more: 'Corrections asked',
    verified: 'Approved',
    rejected: 'Rejected',
    withdrawn: 'Withdrawn',
  };

export const PROJECT_WORD: Record<AdminProfessionalRecord['projects'][number]['status'], string> = {
  draft: 'Draft',
  published: 'Published',
  hidden: 'Hidden by the member',
  held_for_review: 'Held for review',
};

/** "service_areas" reads "service areas". */
export const missingWord = (item: string) => item.replace(/_/g, ' ');

/** HZ-02: the items of the published minimum, as staff read them in the filter and the record. */
export const MINIMUM_WORD: Record<ProfileMinimumCode, string> = {
  headline: 'headline',
  bio: 'about text',
  service_area: 'service area',
  budget_band: 'budget',
  language: 'language',
  cover: 'logo or cover picture',
  project_photos: 'project with 3 photos',
};
export const MINIMUM_CODES = Object.keys(MINIMUM_WORD) as ProfileMinimumCode[];

export const REGISTER_COPY = {
  title: 'Professionals',
  intro: 'Everyone who registered as a professional, and whether homeowners can see them now.',
  loadFailed: "We couldn't load professionals.",
  loadFailedLine: 'Try again.',
  none: 'No professionals here',
  noMatch: 'No results for this search and these filters',
  forbidden: 'You cannot open professionals',
  forbiddenLine: 'This page needs the Ops role.',
  gone: 'This professional no longer exists',
  goneLine: 'The account may have been deleted.',
  live: 'Live in the marketplace. Homeowners can find this profile now.',
  notLive: 'Not in the marketplace.',
  changed: 'This was changed by someone else. Close this and reload the record.',
  staleRecord:
    "Your change was saved, but we couldn't read the record again. This is how it was before.",
  reloadFailed: "We couldn't read the record again. This is how it was before.",
  ownAccount: 'This is your own member account. Ask a colleague.',
  ownSuspension: 'You suspended this verification, so a different staff member must reinstate it.',
  noteGuide: 'Only staff can read notes. Never write a phone or ID number here.',
} as const;
