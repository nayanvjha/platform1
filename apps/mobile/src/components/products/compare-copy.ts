import { localised } from '@/lib/i18n';

/**
 * Design parity P2.14 (screens 069 and 070): the words of "Compare products". Every value on the
 * compare screen comes from the product record itself; these are only labels and states. No price
 * words beyond the honest line (D-EC-0601), and availability uses the record's own three statuses,
 * never "in stock". Plain British English, sentence case, no em dashes.
 */
export const COMPARE = localised({
  en: {
    title: 'Compare products',
    count: (n: number) => (n === 1 ? '1 product' : `${n} products`),
    loading: 'Loading the products to compare',
    failed: 'We couldn’t load these products. Try again in a moment.',
    offline: 'You are offline. Connect to compare products.',
    tryAgain: 'Try again',
    empty: 'Nothing to compare yet.',
    emptyBody: 'Open a product and tap “Compare”, then add one or two more.',
    oneLeft: 'Add one more product to compare side by side.',
    browse: 'Browse products',
    open: 'Open',
    remove: 'Remove',
    removeLabel: (name: string) => `Remove ${name} from the comparison`,
    openLabel: (name: string) => `Open ${name}`,
    column: (letter: string, name: string) => `Product ${letter}: ${name}`,
    gone: 'No longer listed on Tatva',
    noPhoto: 'No photo yet',
    different: 'Different',
    differentLabel: 'These differ',
    // Row labels, in the order of reference 070.
    category: 'Category',
    materials: 'Material and colour',
    sizes: 'Sizes',
    finishes: 'Finishes',
    availability: 'Availability',
    supplier: 'Supplier',
    dataState: 'Data state',
    price: 'Price',
    // Values built from the record's own fields.
    sizeLine: (label: string | null, w: string, d: string, h: string) =>
      `${label ? `${label}: ` : ''}W ${w} × D ${d} × H ${h} mm`,
    availabilityLine: (
      status: string,
      city: string,
      sizeLabel: string | null,
      day: string,
      source: string,
    ) => `${status} in ${city}${sizeLabel ? ` (${sizeLabel})` : ''}, as of ${day}, from ${source}`,
    // Values for a field the record leaves empty.
    noMaterials: 'Not tagged yet',
    noFinishes: 'None listed',
    noAvailability: 'Not stated by the supplier',
    noSupplier: 'Brand’s own specification',
    // The product page's compare control (069).
    add: 'Compare',
    addHelp: 'Compare this with up to two more products.',
    full: 'You are comparing 3 products. Remove one to add this.',
    added: 'Added to compare. Open another product and add it too.',
    inCompare: (n: number) => (n === 1 ? '1 product to compare' : `${n} products to compare`),
    and: (names: string[]) =>
      names.length <= 1
        ? (names[0] ?? '')
        : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`,
    compareNow: 'Compare now',
    takeOut: 'Remove from compare',
  },
} as const);
