import {
  PRO_BUDGET_BAND_LABEL,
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

/** The header's price band (FR-2), shared with the web. */
export { priceBandText } from '@tatva/contracts';

export const bandLabel = (b: ProBudgetBand) => PRO_BUDGET_BAND_LABEL[b];
export const languageLabel = (l: WorkLanguage) => LANGUAGES.find((x) => x.id === l)?.label ?? l;

export const PROFILE_V2 = {
  checkedTitle: 'Checked by Tatva',
  bandsTitle: 'Budget and languages',
  bands: 'Project sizes',
  languages: 'Works in',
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
