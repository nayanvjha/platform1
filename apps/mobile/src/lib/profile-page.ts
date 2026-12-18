import {
  ProfessionalPage,
  PROFILE_SELF_DECLARED,
  type ProBudgetBand,
  type WorkLanguage,
} from '@tatva/contracts';
import { api } from './api';
import { featureOn, type Features } from './features';
import { BUDGET_BANDS, LANGUAGES } from './pro-registration';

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

/** Lakh rupees at each band's ends; null is open (HZ-01 codes). */
const ENDS: Record<ProBudgetBand, [number | null, number | null]> = {
  under_5l: [null, 5],
  '5_to_15l': [5, 15],
  '15_to_40l': [15, 40],
  '40l_plus': [40, null],
};
const ORDER = BUDGET_BANDS.map((b) => b.id);

/**
 * The header's price band (FR-2): one range when the bands the professional ticked touch each
 * other, else the bands named one by one, so a gap is never hidden. Null when none were ticked.
 */
export function priceBandText(bands: readonly ProBudgetBand[]): string | null {
  const sorted = ORDER.filter((b) => bands.includes(b));
  if (sorted.length === 0) return null;
  const contiguous = sorted.every(
    (b, i) => i === 0 || ORDER.indexOf(b) === ORDER.indexOf(sorted[i - 1]!) + 1,
  );
  if (!contiguous) return sorted.map(bandLabel).join(', ');
  const lo = ENDS[sorted[0]!][0];
  const hi = ENDS[sorted[sorted.length - 1]!][1];
  if (lo === null && hi === null) return 'Projects of any size';
  if (lo === null) return `Projects up to ${hi} lakh rupees`;
  if (hi === null) return `Projects above ${lo} lakh rupees`;
  return `Projects of ${lo} to ${hi} lakh rupees`;
}

export const bandLabel = (b: ProBudgetBand) => BUDGET_BANDS.find((x) => x.id === b)?.label ?? b;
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
