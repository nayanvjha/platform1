import {
  claimReasonText,
  claimValueIssue,
  type ClaimKind,
  type ProfessionalClaim,
  ProfessionalClaimList,
  type PutClaim,
} from '@tatva/contracts';
import type { Tone } from '@/theme';
import { api } from '@/lib/api';
import { formatDay } from '@/lib/dates';
import { featureOn, type Features } from '@/lib/features';

/**
 * HZ-03 on the phone: each claim a professional makes, with its evidence state in words, behind
 * `mvx_pro_claims`. Only Tatva staff can verify; this screen declares or submits.
 */
export const claimsOn = (f: Features) => featureOn(f, 'mvx_pro_claims');

export const fetchClaims = () =>
  api.request('/professionals/me/claims', { schema: ProfessionalClaimList });

export const putClaim = (body: PutClaim) =>
  api.request('/professionals/me/claims', {
    method: 'PUT',
    body,
    schema: ProfessionalClaimList,
  });

export const KIND: Record<
  ClaimKind,
  {
    title: string;
    field: string;
    placeholder: string;
    multi: boolean;
    keyboard: 'default' | 'number-pad';
  }
> = {
  coa: {
    title: 'Council of Architecture registration',
    field: 'COA registration number',
    placeholder: 'CA/2019/12345',
    multi: false,
    keyboard: 'default',
  },
  gstin: {
    title: 'GST registration',
    field: 'GSTIN',
    placeholder: '15 characters, for example 27AAPFU0939F1ZV',
    multi: false,
    keyboard: 'default',
  },
  experience_years: {
    title: 'Years of experience',
    field: 'Years',
    placeholder: 'For example 12',
    multi: false,
    keyboard: 'number-pad',
  },
  qualification: {
    title: 'Qualification',
    field: 'Qualification and institution',
    placeholder: 'For example B.Arch, School of Planning and Architecture',
    multi: true,
    keyboard: 'default',
  },
  award: {
    title: 'Award',
    field: 'Award and year',
    placeholder: 'For example IIID Design Excellence 2024',
    multi: true,
    keyboard: 'default',
  },
};

/** The order rows appear in: required first, then the fixed order. */
export const ORDER: ClaimKind[] = ['coa', 'gstin', 'experience_years', 'qualification', 'award'];

/** The words a field error shows for a format the server would refuse. */
const ISSUE: Record<string, string> = {
  claim_value_length: 'Enter between 1 and 200 characters.',
  coa_format: 'A COA number looks like CA/2019/12345.',
  gstin_format: 'A GSTIN has 15 characters, for example 27AAPFU0939F1ZV.',
  experience_years_format: 'Enter a whole number of years, 0 to 99.',
};
export function valueProblem(kind: ClaimKind, value: string): string | null {
  const issue = claimValueIssue(kind, kind === 'gstin' ? value.toUpperCase() : value);
  return issue ? (ISSUE[issue] ?? 'Check this value.') : null;
}

/** The state in words, never colour alone (FR-5, AC-8), and what to do next. */
export function stateOf(c: ProfessionalClaim | null): {
  word: string;
  tone: Tone;
  next: string | null;
  reason: string | null;
} {
  if (!c) return { word: 'Not provided', tone: 'neutral', next: 'Add', reason: null };
  switch (c.state) {
    case 'verified':
      return {
        word: c.decided_on
          ? `Verified by Tatva on ${formatDay(c.decided_on)}`
          : 'Verified by Tatva',
        tone: 'success',
        next: null,
        reason: null,
      };
    case 'submitted':
      return c.reason_code
        ? {
            word: 'Tatva needs more',
            tone: 'warning',
            next: 'Send again',
            reason: claimReasonText(c.reason_code),
          }
        : { word: 'Submitted, waiting for Tatva', tone: 'info', next: null, reason: null };
    case 'rejected':
      return {
        word: 'Not accepted',
        tone: 'danger',
        next: 'Resubmit',
        reason: claimReasonText(c.reason_code),
      };
    default:
      return {
        word: 'Self-declared',
        tone: 'neutral',
        next: 'Submit for checking',
        reason: null,
      };
  }
}
