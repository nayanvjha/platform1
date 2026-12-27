/**
 * A city's display name from its slug (D-DS-330): "gurugram" reads "Gurugram", "new-delhi" reads
 * "New Delhi". There is no cities table; `localities.city_slug` holds the slug.
 */
export function cityName(slug: string): string {
  return slug
    .split('-')
    .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(' ');
}

/**
 * INT-03 FR-8: the cities next to a city, for widening a search that found too few people. Geography
 * only: cities of one metropolitan area, both ways. A city with none listed here is never widened.
 */
const METRO_AREAS: readonly (readonly string[])[] = [
  ['gurugram', 'new-delhi', 'delhi', 'faridabad', 'noida', 'greater-noida', 'ghaziabad'],
  ['mumbai', 'navi-mumbai', 'thane'],
  ['pune', 'pimpri-chinchwad'],
  ['hyderabad', 'secunderabad'],
  ['kolkata', 'howrah'],
  ['chandigarh', 'mohali', 'panchkula'],
  ['ahmedabad', 'gandhinagar'],
];

export function nearbyCities(slug: string): string[] {
  return (METRO_AREAS.find((m) => m.includes(slug)) ?? []).filter((c) => c !== slug);
}
