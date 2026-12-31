import { resetLocale, setLocaleOverride } from '@/lib/i18n';
import { COLLECTIONS } from './copy';

/**
 * P0.1: collections copy moved onto `localised()` with no visible change. These are the words the
 * file held before the move; they must read the same in English and, while no Hindi words exist,
 * in Hindi too (every key falls back to English).
 */
const BEFORE = {
  segment: 'Collections',
  title: 'Collections',
  filters: 'Filters',
  apply: 'Apply',
  clear: 'Clear filters',
  empty: 'No designs match these filters.',
  emptyHome: 'Collections are being prepared. Browse Ideas in the meantime.',
  type: 'Type',
  style: 'Style',
  colour: 'Colour',
  material: 'Material',
  roomSize: 'Room size',
  sizes: { small: 'Small', medium: 'Medium', large: 'Large' },
  realOnly: 'Real projects only',
  hideAi: 'Hide Tatva AI images',
  sort: 'Sort',
  sorts: { recommended: 'Recommended', newest: 'Newest', most_saved: 'Most saved' },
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
  // Design Library: the home's covers.
  rooms: 'Rooms',
  browse: 'Browse by',
  allDesigns: 'All designs',
  search: 'Search all designs',
  searchHint: 'For example, velvet sofa',
};

function expectUnchanged() {
  for (const [key, value] of Object.entries(BEFORE)) {
    expect(COLLECTIONS[key as keyof typeof BEFORE]).toEqual(value);
  }
  expect(COLLECTIONS.filtersCount(0)).toBe('Filters');
  expect(COLLECTIONS.filtersCount(2)).toBe('Filters (2)');
  expect(COLLECTIONS.listFor('Kitchens')).toBe('Designs in Kitchens');
  expect(COLLECTIONS.searchIn('Kitchens')).toBe('Search in Kitchens');
  expect(COLLECTIONS.designs(12)).toBe('12 designs');
  expect(Object.keys(COLLECTIONS).sort()).toEqual(
    [...Object.keys(BEFORE), 'filtersCount', 'listFor', 'designs', 'showAll', 'searchIn'].sort(),
  );
}

beforeEach(() => resetLocale());

it('reads exactly as before in English', async () => {
  await setLocaleOverride('en');
  expectUnchanged();
});

it('falls back to the same English words in Hindi until Hindi words are added', async () => {
  await setLocaleOverride('hi');
  expectUnchanged();
});
