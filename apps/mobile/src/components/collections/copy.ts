import { localised } from '@/lib/i18n';

/**
 * G-08: the phone's collections words, the same as the web's (G-07). British spelling, no figures.
 * P0.1: the worked example of the locale convention (`packages/core/src/i18n/README.md`). English
 * is complete; another locale (e.g. `hi`) adds only the keys it translates, and every key it
 * leaves out shows in English.
 */
export const COLLECTIONS = localised({
  en: {
    segment: 'Collections',
    title: 'Collections',
    filters: 'Filters',
    filtersCount: (n: number) => (n ? `Filters (${n})` : 'Filters'),
    apply: 'Apply',
    clear: 'Clear filters',
    empty: 'No designs match these filters.',
    emptyHome: 'Collections are being prepared. Browse Ideas in the meantime.',
    type: 'Type',
    style: 'Style',
    colour: 'Colour',
    material: 'Material',
    roomSize: 'Room size',
    sizes: { small: 'Small', medium: 'Medium', large: 'Large' } as const,
    realOnly: 'Real projects only',
    hideAi: 'Hide Tatva AI images',
    sort: 'Sort',
    sorts: { recommended: 'Recommended', newest: 'Newest', most_saved: 'Most saved' } as const,
    madeWithAi: 'Made with Tatva AI',
    estimated: 'Estimated',
    details: 'Details',
    products: 'Products',
    findSimilar: 'Find similar products',
    similar: 'Similar designs',
    save: 'Save',
    share: 'Share',
    offlineSave: 'Connect to save or share.',
    offline: "You're offline. Showing what was saved on this phone.",
    noLonger: 'No longer available',
    listFor: (t: string) => `Designs in ${t}`,
    designs: (n: number) => `${n} designs`,
    rooms: 'Rooms',
    browse: 'Browse by',
    allDesigns: 'All designs',
    search: 'Search all designs',
    searchIn: (t: string) => `Search in ${t}`,
    searchHint: 'For example, velvet sofa',
    showAll: (n: number) => `Show all ${n}`,
  } as const,
});
