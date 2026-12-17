import {
  MAX_SERVICE_AREAS,
  MAX_STYLE_TAGS,
  type RegistrationMissing,
  type RegistrationStep,
  type ValidationFieldIssue,
} from '@tatva/contracts';

/**
 * HZ-01 registration v2 rules, kept pure so the API and its tests share one meaning. The contract's
 * zod schema already checks shapes; these add the cross-field limits and the completeness order.
 */

const PINCODE = /^[1-9][0-9]{5}$/;

/** A six-digit Indian pincode written with ASCII digits; the first digit is 1 to 9. */
export function isPincode(code: string): boolean {
  return PINCODE.test(code);
}

function duplicates(values: string[], field: string): ValidationFieldIssue[] {
  const seen = new Set<string>();
  const out: ValidationFieldIssue[] = [];
  values.forEach((v, i) => {
    if (seen.has(v)) out.push({ path: `${field}.${i}`, rule: 'duplicate' });
    seen.add(v);
  });
  return out;
}

/** At least one area, at most 30 across localities and pincodes, no repeats. */
export function areaIssues(localityIds: string[], pincodes: string[]): ValidationFieldIssue[] {
  const dup = [...duplicates(localityIds, 'locality_ids'), ...duplicates(pincodes, 'pincodes')];
  if (dup.length > 0) return dup;
  const total = localityIds.length + pincodes.length;
  if (total === 0) return [{ path: 'pincodes', rule: 'no_areas' }];
  if (total > MAX_SERVICE_AREAS) return [{ path: 'pincodes', rule: 'too_many_areas' }];
  return [];
}

/** At most five distinct styles. */
export function styleIssues(styleIds: string[]): ValidationFieldIssue[] {
  const dup = duplicates(styleIds, 'style_ids');
  if (dup.length > 0) return dup;
  if (styleIds.length > MAX_STYLE_TAGS) return [{ path: 'style_ids', rule: 'too_many_styles' }];
  return [];
}

export interface RegistrationFacts {
  hasPrimary: boolean;
  areas: number;
  bands: number;
  languages: number;
  /** Optional steps the professional has passed (`styles`, `business`, `listing_rule`). */
  stepsSeen: readonly string[];
}

/** What registration v2 still needs, in step order. */
export function registrationMissing(f: RegistrationFacts): RegistrationMissing[] {
  const out: RegistrationMissing[] = [];
  if (!f.hasPrimary) out.push('primary_category');
  if (f.areas === 0) out.push('service_area');
  if (f.bands === 0) out.push('budget_bands');
  if (f.languages === 0) out.push('languages');
  return out;
}

/** The first step not yet done; null when the listing rule has been seen and nothing is missing. */
export function nextRegistrationStep(f: RegistrationFacts): RegistrationStep | null {
  if (!f.hasPrimary) return 'trade';
  if (f.areas === 0) return 'areas';
  if (f.bands === 0) return 'budget';
  if (f.languages === 0) return 'languages';
  for (const step of ['styles', 'business', 'listing_rule'] as const) {
    if (!f.stepsSeen.includes(step)) return step;
  }
  return null;
}
