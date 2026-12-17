/**
 * Sign-up additions (TATVA-DOCS/51-PROFESSIONAL-MARKETPLACE/08): which price bases suit a trade, and
 * the declaration accepted with a submission. The prices are the professional's own figures about
 * their own work; nothing here is a Tatva average, estimate or comparison (D-PM-09, D-BF-0920).
 */

/** In the order lists show them. The contract's `ProfessionalRateBasis` holds the same values. */
export const PROFESSIONAL_RATE_BASES = [
  'design_fee_sqft',
  'per_sqft',
  'per_running_ft',
  'per_room',
  'per_piece',
  'per_point',
  'per_visit',
  'per_hour',
  'per_day',
  'per_project',
] as const;
export type ProfessionalRateBasis = (typeof PROFESSIONAL_RATE_BASES)[number];

/** How a price basis reads after an amount. */
export const PROFESSIONAL_RATE_BASIS_LABEL: Readonly<Record<ProfessionalRateBasis, string>> = {
  design_fee_sqft: 'per sq ft, design fee',
  per_sqft: 'per sq ft',
  per_running_ft: 'per running ft',
  per_room: 'per room',
  per_piece: 'per piece',
  per_point: 'per point',
  per_visit: 'per visit',
  per_hour: 'per hour',
  per_day: 'per day',
  per_project: 'per project',
};

const BY_TRADE: Readonly<Record<string, readonly ProfessionalRateBasis[]>> = {
  'interior-designers': ['design_fee_sqft', 'per_project', 'per_visit'],
  architects: ['design_fee_sqft', 'per_project', 'per_visit'],
  contractors: ['per_sqft', 'per_project', 'per_day'],
  'civil-site': ['per_sqft', 'per_project', 'per_day'],
  carpenters: ['per_sqft', 'per_piece', 'per_day'],
  electricians: ['per_point', 'per_visit', 'per_day'],
  plumbers: ['per_point', 'per_visit', 'per_day'],
  painters: ['per_sqft', 'per_room'],
  modular: ['per_sqft', 'per_running_ft', 'per_project'],
  lighting: ['per_point', 'per_room', 'per_project'],
  flooring: ['per_sqft', 'per_running_ft'],
  'marble-stone': ['per_sqft', 'per_running_ft'],
  'false-ceiling': ['per_sqft', 'per_running_ft'],
  furniture: ['per_piece', 'per_sqft', 'per_project'],
  'home-automation': ['per_point', 'per_room', 'per_project'],
  'other-specialists': PROFESSIONAL_RATE_BASES,
};

/**
 * The bases a professional may use: the union over every trade they hold, in list order. A trade
 * staff added later is not in the table and allows every basis.
 */
export function rateBasesFor(tradeSlugs: readonly string[]): ProfessionalRateBasis[] {
  const allowed = new Set(
    tradeSlugs.flatMap((slug) =>
      Object.hasOwn(BY_TRADE, slug) ? BY_TRADE[slug]! : PROFESSIONAL_RATE_BASES,
    ),
  );
  return PROFESSIONAL_RATE_BASES.filter((basis) => allowed.has(basis));
}

/**
 * The declaration a professional accepts when sending details to be checked (D-PM-10). Draft wording,
 * waiting for legal review: a change of words is a new version, and the old one stays in the list
 * below because installed apps still send it.
 */
export const PROFESSIONAL_DECLARATION = {
  version: '2026-12-draft-1',
  text: 'The documents and details I am sending are true and belong to me or my business. I understand Tatva may check them and may remove my profile if they are not.',
} as const;

/** Every version the API accepts. */
export const PROFESSIONAL_DECLARATION_VERSIONS: readonly string[] = [
  PROFESSIONAL_DECLARATION.version,
];
