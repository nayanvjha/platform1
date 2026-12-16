import type {
  AdminProfessionalRecord,
  ProfessionalRate,
  QualificationKind,
} from '@tatva/contracts';
import { PROFESSIONAL_RATE_BASIS_LABEL } from '@tatva/core';
import { longDate } from './admin-list';
import { inr } from './project-record-admin';

/**
 * Words for what a professional added about themselves (TATVA-DOCS/51-PROFESSIONAL-MARKETPLACE/08),
 * shared by the staff console and the public profile. The phone says the same things.
 */

const KIND_WORD: Record<QualificationKind, string> = {
  degree: 'Degree',
  diploma: 'Diploma',
  certificate: 'Certificate',
  licence: 'Licence',
  training: 'Training',
};

/** "Certificate · City Skills Institute · 2014": what was given, and nothing for what was not. */
export const qualificationDetail = (q: {
  kind: QualificationKind;
  institution: string | null;
  year: number | null;
}): string => [KIND_WORD[q.kind], q.institution, q.year].filter(Boolean).join(' · ');

/** A price range with its unit, such as "per project": the professional's own figure, never a Tatva estimate. */
export function priceText(r: Omit<ProfessionalRate, 'note'>): string {
  const range = r.amount_max_paise !== null && r.amount_max_paise > r.amount_min_paise;
  const amount = range
    ? `${inr(r.amount_min_paise)} to ${inr(r.amount_max_paise!)}`
    : inr(r.amount_min_paise);
  return `${amount} ${PROFESSIONAL_RATE_BASIS_LABEL[r.basis]}`;
}

export const declarationText = (d: AdminProfessionalRecord['declarations'][number]): string =>
  `Accepted on ${longDate(d.accepted_at)}, wording ${d.version}`;

/** The staff console's words. */
export const EXTRAS_COPY = {
  noLogo: 'No logo added.',
  logoFailed: "We couldn't open the logo.",
  noQualifications: 'No qualifications added.',
  noPrices: 'No prices added.',
  notChecked: 'Not checked by Tatva',
  notRecorded: 'Not recorded: sent from an earlier version of the app.',
  nothingSent: 'Nothing has been sent for verification, so nothing was accepted.',
  loadFailed: "We couldn't load these details. The rest of this case still works.",
  wordsChanged:
    'The professional changed this entry after you opened the record. Nothing was saved. Reload the record and read it again.',
  checkChanged:
    'This check was already changed, perhaps by a colleague. Nothing was saved. Reload the record to see it as it is now.',
} as const;
