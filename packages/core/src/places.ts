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
