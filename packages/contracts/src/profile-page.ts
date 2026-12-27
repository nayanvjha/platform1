import { ProfessionalExtras } from './professional-extras';
import { ProBudgetBand, PublicClaims, TravelLimitKm, WorkLanguage } from './professionals';
import { z } from './zod';

/**
 * HZ-07, the professional profile page v2 (TATVA-MVP-EXPERIENCE). The page is composed on the
 * client from routes that each own their data: the strict profile (`GET /professionals/{slug}`,
 * never given a new field because installed apps parse it closed), the extras (rates, logo,
 * qualifications), the HZ-03 claims, the HZ-05 reviews, and this route,
 * `GET /professionals/{slug}/page`, which adds the self-declared HZ-01 facts a homeowner reads on
 * the page. 404 while `features.mvx_profile_v2` is off, so clients fall back to the old page; the
 * same 404 and the same 301 from a previous slug as the profile.
 *
 * Everything here is self-declared by the professional and is labelled so on screen. No phone,
 * email, address, GSTIN or registration number is ever part of it.
 */
export const ProfileStyle = z.object({ slug: z.string(), name: z.string() }).strict();
export type ProfileStyle = z.infer<typeof ProfileStyle>;

export const ProfessionalPage = z
  .object({
    /** The project sizes the professional says they take on, smallest first. */
    budget_bands: z.array(ProBudgetBand),
    /** The languages they work in, in the order of `WorkLanguage`. */
    languages: z.array(WorkLanguage),
    /** Up to 5 active styles they declared (HZ-01). */
    styles: z.array(ProfileStyle).max(5),
    /** Service coverage by pincode, never a home address (HZ-01 FR-2). */
    pincodes: z.array(z.string().regex(/^[1-9][0-9]{5}$/)).max(30),
    travel_limit_km: TravelLimitKm.nullable(),
    remote_ok: z.boolean(),
  })
  .strict();
export type ProfessionalPage = z.infer<typeof ProfessionalPage>;

/**
 * `GET /professionals/me/preview/facts` (HZ-02 FR-4): what the page shows beside the profile, for
 * the owner's own "Preview as client", listed or not. The public routes answer 404 for an unlisted
 * profile, so the preview reads its own. `page` and `claims` are null while their switch is off.
 */
export const ProfessionalPreviewFacts = z
  .object({
    page: ProfessionalPage.nullable(),
    claims: PublicClaims.nullable(),
    extras: ProfessionalExtras,
  })
  .strict();
export type ProfessionalPreviewFacts = z.infer<typeof ProfessionalPreviewFacts>;

/**
 * FR-1: the one section order of the page, top to bottom, shared by the phone and the web. A
 * section with nothing to show is left out, never shown as "No data".
 */
export const PROFILE_PAGE_SECTIONS = [
  'header',
  'actions',
  'checked_by_tatva',
  'about',
  'services_and_areas',
  'bands_and_languages',
  'rates',
  'projects',
  'reviews',
  'report_and_help',
] as const;
export type ProfilePageSection = (typeof PROFILE_PAGE_SECTIONS)[number];

/** FR-4 and FR-5: how many projects and reviews the page shows before "See all". */
export const PROFILE_PAGE_PROJECTS_SHOWN = 6;
export const PROFILE_PAGE_REVIEWS_SHOWN = 3;

/** The words beside every self-declared fact on the page (P8). */
export const PROFILE_SELF_DECLARED = 'Self-declared by the professional';

/** The words for each HZ-01 budget band, one source for the phone and the web. */
export const PRO_BUDGET_BAND_LABEL: Record<ProBudgetBand, string> = {
  under_5l: 'Up to 5 lakh rupees',
  '5_to_15l': '5 to 15 lakh rupees',
  '15_to_40l': '15 to 40 lakh rupees',
  '40l_plus': 'Above 40 lakh rupees',
};

/** Lakh rupees at each band's ends; null is open. */
const BAND_ENDS: Record<ProBudgetBand, [number | null, number | null]> = {
  under_5l: [null, 5],
  '5_to_15l': [5, 15],
  '15_to_40l': [15, 40],
  '40l_plus': [40, null],
};

/**
 * The header's price band (FR-2), self-declared: one range when the bands the professional ticked
 * touch each other, else the bands named one by one, so a gap is never hidden. Null when none.
 */
export function priceBandText(bands: readonly ProBudgetBand[]): string | null {
  const order = ProBudgetBand.options;
  const sorted = order.filter((b) => bands.includes(b));
  if (sorted.length === 0) return null;
  const contiguous = sorted.every(
    (b, i) => i === 0 || order.indexOf(b) === order.indexOf(sorted[i - 1]!) + 1,
  );
  if (!contiguous) return sorted.map((b) => PRO_BUDGET_BAND_LABEL[b]).join(', ');
  const lo = BAND_ENDS[sorted[0]!][0];
  const hi = BAND_ENDS[sorted[sorted.length - 1]!][1];
  if (lo === null && hi === null) return 'Projects of any size';
  if (lo === null) return `Projects up to ${hi} lakh rupees`;
  if (hi === null) return `Projects above ${lo} lakh rupees`;
  return `Projects of ${lo} to ${hi} lakh rupees`;
}
