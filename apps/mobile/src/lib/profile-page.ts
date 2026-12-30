import {
  CLAIM_SELF_DECLARED,
  CLAIM_VERIFIED_PREFIX,
  PRO_BUDGET_BAND_LABEL,
  PublicClaims,
  ProfessionalPage,
  PROFILE_SELF_DECLARED,
  type ProBudgetBand,
  type WorkLanguage,
} from '@tatva/contracts';
import { api } from './api';
import { featureOn, type Features } from './features';
import { LANGUAGES } from './pro-registration';

/**
 * HZ-07: the professional profile page v2 on the phone, behind `mvx_profile_v2`. The page reads
 * the self-declared facts from `GET /professionals/{slug}/page`; a 404 there (switch off, or an
 * older server) leaves the old page exactly as it was.
 */
export const profileV2On = (f: Features) => featureOn(f, 'mvx_profile_v2');

export const profilePageApi = (slug: string, screenId?: string) =>
  api.request(`/professionals/${encodeURIComponent(slug)}/page`, {
    schema: ProfessionalPage,
    screenId,
  });

/** HZ-03 public claims (`mvx_pro_claims`): what staff checked, and what is only declared. */
export const profileClaimsOn = (f: Features) => featureOn(f, 'mvx_pro_claims');

export const profileClaimsApi = (slug: string, screenId?: string) =>
  api.request(`/professionals/${encodeURIComponent(slug)}/claims`, {
    schema: PublicClaims,
    screenId,
  });

/** "Checked by Tatva staff on 6 Dec 2026" for a verified claim (P8, HZ-03 FR-6). */
export function verifiedLine(decidedOn: string | null): string {
  if (!decidedOn) return CLAIM_VERIFIED_PREFIX.replace(/ on$/, '');
  const d = new Date(decidedOn);
  if (Number.isNaN(d.getTime())) return CLAIM_VERIFIED_PREFIX.replace(/ on$/, '');
  const day = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(d);
  return `${CLAIM_VERIFIED_PREFIX} ${day}`;
}
export const CLAIM_SELF_DECLARED_LINE = CLAIM_SELF_DECLARED;

/** The header's price band (FR-2), shared with the web. */
export { priceBandText } from '@tatva/contracts';

export const bandLabel = (b: ProBudgetBand) => PRO_BUDGET_BAND_LABEL[b];
export const languageLabel = (l: WorkLanguage) => LANGUAGES.find((x) => x.id === l)?.label ?? l;

export const PROFILE_V2 = {
  checkedTitle: 'Checked by Tatva',
  bandsTitle: 'Budget and languages',
  bands: 'Project sizes',
  languages: 'Languages',
  styles: 'Styles',
  remote: 'Video consultation available',
  travel: (km: number) => `Travels up to ${km} km`,
  pincodes: (n: number) => (n === 1 ? 'Also covers 1 pincode' : `Also covers ${n} pincodes`),
  selfDeclared: PROFILE_SELF_DECLARED,
  factsFailed: "These details didn't load.",
  reportTitle: 'Report and help',
  report: 'Report this profile',
  help: 'Help',
  savedCopy: 'Saved copy',
} as const;
