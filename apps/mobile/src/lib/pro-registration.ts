import {
  MAX_SERVICE_AREAS,
  MAX_STYLE_TAGS,
  RegistrationState,
  type ProBudgetBand,
  type TravelLimitKm,
  type WorkLanguage,
} from '@tatva/contracts';
import { api } from '@/lib/api';
import { featureOn, type Features } from '@/lib/features';

/**
 * HZ-01 registration v2 on the phone: service reach (pincodes, travel limit, remote) and work
 * preferences (budget bands, languages, styles), behind `mvx_pro_registration_v2`. The old five
 * steps are unchanged while the switch is off.
 */
export const registrationV2On = (f: Features) => featureOn(f, 'mvx_pro_registration_v2');

export const fetchRegistration = () =>
  api.request('/professionals/me/registration', { schema: RegistrationState });

export const BUDGET_BANDS: { id: ProBudgetBand; label: string; spoken: string }[] = [
  { id: 'under_5l', label: 'Up to 5 lakh rupees', spoken: 'up to 5 lakh rupees' },
  { id: '5_to_15l', label: '5 to 15 lakh rupees', spoken: '5 to 15 lakh rupees' },
  { id: '15_to_40l', label: '15 to 40 lakh rupees', spoken: '15 to 40 lakh rupees' },
  { id: '40l_plus', label: 'Above 40 lakh rupees', spoken: 'above 40 lakh rupees' },
];

export const LANGUAGES: { id: WorkLanguage; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'Hindi' },
  { id: 'mr', label: 'Marathi' },
  { id: 'gu', label: 'Gujarati' },
  { id: 'ta', label: 'Tamil' },
  { id: 'te', label: 'Telugu' },
  { id: 'kn', label: 'Kannada' },
  { id: 'ml', label: 'Malayalam' },
  { id: 'bn', label: 'Bengali' },
  { id: 'pa', label: 'Punjabi' },
];

export const TRAVEL_LIMITS: TravelLimitKm[] = [5, 10, 25, 50];

export { MAX_SERVICE_AREAS, MAX_STYLE_TAGS };

/** Pincode input: digits only, six long, not starting with 0 (India Post). */
export function pincodeProblem(
  raw: string,
  existing: string[],
  localityCount: number,
): string | null {
  const p = raw.trim();
  if (!/^\d{6}$/.test(p)) return 'Enter a six-digit pincode.';
  if (p.startsWith('0')) return 'An Indian pincode does not start with 0.';
  if (existing.includes(p)) return 'You have already added this pincode.';
  if (existing.length + localityCount >= MAX_SERVICE_AREAS)
    return `You can add up to ${MAX_SERVICE_AREAS} areas in all.`;
  return null;
}

/** Toggles an id in a list, keeping the order of first choice. */
export function toggled<T>(list: T[], id: T, max?: number): T[] {
  if (list.includes(id)) return list.filter((x) => x !== id);
  if (max !== undefined && list.length >= max) return list;
  return [...list, id];
}
