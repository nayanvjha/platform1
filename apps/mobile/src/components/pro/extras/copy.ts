import {
  PROFESSIONAL_EXTRAS_LIMITS as LIMIT,
  type OwnQualification,
  type ProfessionalRate,
  type ProfessionalRateBasis,
  type QualificationKind,
} from '@tatva/contracts';
import { PROFESSIONAL_RATE_BASIS_LABEL } from '@tatva/core';
import { rupees } from '@/lib/pro-tools';

/** The owner's words for the logo, qualifications and prices (D-PM-06 to D-PM-09). */
export const EXTRAS = {
  title: 'Logo, qualifications and prices',
  barTitle: 'Extra details',
  intro: 'All of this is optional. It helps homeowners know you better.',
  logo: 'Logo',
  qualifications: 'Qualifications',
  qualificationsNote:
    'Homeowners see "Not checked by Tatva" beside each one until our team has checked it.',
  noQualifications: 'No qualifications added yet.',
  addQualification: 'Add a qualification',
  editQualification: 'Edit qualification',
  prices: 'Typical prices',
  pricesNote:
    'Your own figures for your own work. Homeowners see them as a guide and ask you for a quotation.',
  noPrices: 'No prices added yet.',
  addPrice: 'Add a price',
  editPrice: 'Edit price',
  noBases: 'Choose your category first, then add the prices that suit it.',
  limit: (n: number) => `You can add up to ${n}. Remove one to add another.`,
  basisNotForTrade: "This price doesn't suit your categories now. Change it or remove it.",
  changedElsewhere:
    'Your qualifications were changed on another device. Check the list, then save again.',
  saveFailed: "We couldn't save your changes. They're still here. Try again.",
  skip: 'Skip for now',
  empty: 'Add your logo, qualifications and prices',
  loadFailed: "We couldn't load your logo, qualifications and prices",
  logoBusyLeave: 'Your logo upload will stop.',
  logoBusySaved: 'Your logo is still being checked. Stay here until it is done.',
} as const;

export const KIND_LABEL: Readonly<Record<QualificationKind, string>> = {
  degree: 'Degree',
  diploma: 'Diploma',
  certificate: 'Certificate',
  licence: 'Licence',
  training: 'Training',
};

/** "Per sq ft", "Per sq ft, design fee": a price basis as a choice. */
export function basisLabel(basis: ProfessionalRateBasis): string {
  const label = PROFESSIONAL_RATE_BASIS_LABEL[basis];
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
}

/** A price range with its unit, such as "per sq ft", or one figure. */
export function priceLine(r: ProfessionalRate): string {
  const min = rupees(r.amount_min_paise);
  const figures =
    r.amount_max_paise === null || r.amount_max_paise === r.amount_min_paise
      ? min
      : `${min} to ${rupees(r.amount_max_paise)}`;
  return `${figures} ${PROFESSIONAL_RATE_BASIS_LABEL[r.basis]}`;
}

/** "Degree · CEPT University · 2014 · Checked by Tatva". */
export const qualificationLine = (q: Omit<OwnQualification, 'id' | 'title'>): string =>
  [
    KIND_LABEL[q.kind],
    q.institution,
    q.year,
    q.checked ? 'Checked by Tatva' : 'Not checked by Tatva',
  ]
    .filter(Boolean)
    .join(' · ');

export const yearMax = () => Math.min(LIMIT.year_max, new Date().getFullYear());

export const QUALIFICATION_ERROR = {
  title: 'Enter 2 to 120 characters.',
  institution: 'Enter at least 2 characters, or leave this empty.',
  year: () => `Enter a year from ${LIMIT.year_min} to ${yearMax()}, or leave this empty.`,
} as const;

export const PRICE_ERROR = {
  basis: 'Choose what the price is for.',
  amount: 'Enter an amount in rupees, such as 1,200.',
  tooHigh: `Enter an amount up to ${rupees(LIMIT.amount_paise_max)}.`,
  maxBelowMin: 'The higher amount must be more than the first one.',
} as const;

/** "Logo, 2 qualifications and 1 price", or null when nothing is added. */
export function extrasSummary(x: {
  logo: unknown;
  qualifications: readonly unknown[];
  rates: readonly unknown[];
}): string | null {
  const q = x.qualifications.length;
  const r = x.rates.length;
  const parts = [
    x.logo ? 'Logo' : null,
    q ? `${q} ${q === 1 ? 'qualification' : 'qualifications'}` : null,
    r ? `${r} ${r === 1 ? 'price' : 'prices'}` : null,
  ].filter((p): p is string => p !== null);
  if (parts.length === 0) return null;
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}
