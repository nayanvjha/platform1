import { fireEvent, screen } from '@testing-library/react-native';
import { readFileSync } from 'fs';
import { join } from 'path';
import type { CollectionItemCard, CollectionItemDetail, FeatureFlagId } from '@tatva/contracts';
import { router } from 'expo-router';
import type * as ApiModule from '@/lib/api';
import { ApiError } from '@/lib/api';
import * as lib from '@/lib/collections';
import type { Features } from '@/lib/features';
import { flush, wrap } from '../project-record/testing';
import { CollectionsHomeView } from './CollectionsHome';
import { DesignScreen } from './DesignScreen';

/** G-08: Collections on the phone, against fixtures (no simulator runs; the founder walks the phone). */

type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useFocusEffect: (fn: () => void) => fn(),
  useLocalSearchParams: () => ({}),
}));
const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => ({
  Paths: { cache: {} },
  File: class {
    name: string;
    constructor(_d: unknown, name: string) {
      this.name = name;
    }
    get exists() {
      return mockFiles.has(this.name);
    }
    create() {
      mockFiles.set(this.name, '');
    }
    write(s: string) {
      mockFiles.set(this.name, s);
    }
    text() {
      return Promise.resolve(mockFiles.get(this.name) ?? '');
    }
    delete() {
      mockFiles.delete(this.name);
    }
  },
}));
let mockAuth: object = { kind: 'signed_out' };
let mockFeatures: object = {};
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => mockFeatures,
}));
const mockSaveOpen = jest.fn();
let mockReturnTo = '';
jest.mock('../canvas/SaveToBoard', () => ({
  useSaveToBoard: (returnTo: string) => {
    mockReturnTo = returnTo;
    return { open: mockSaveOpen, sheet: null, saved: new Set<string>() };
  },
}));
jest.mock('@/lib/boards', () => ({ useAppFlags: () => ({ canvas: true, boards: true }) }));
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual<object>('@/lib/auth'),
  useAuth: () => ({ state: mockAuth }),
}));
jest.mock('@/lib/screen-offline', () => ({ useScreenOffline: () => false }));
jest.mock('@/lib/share', () => ({
  publicUrl: (p: string) => `https://tatva.test${p}`,
  shareLink: jest.fn(() => Promise.resolve(true)),
}));

const card = (o: Partial<CollectionItemCard> = {}): CollectionItemCard => ({
  id: '00000000-0000-4000-8000-0000000000a1',
  design_id: '00000000-0000-4000-8000-0000000000d1',
  title: 'Sage L-shaped kitchen',
  file_id: '00000000-0000-4000-8000-0000000000f1',
  made_with_ai: false,
  credit: 'Photo: Tatva Environment',
  source: 'library',
  pinned: false,
  slug: 'sage-l-shaped-kitchen',
  chips: ['12 x 10 ft · Estimated', 'Japandi'],
  portfolio_image_id: null,
  ...o,
});

const features = (on: FeatureFlagId[]): Features =>
  Object.fromEntries(on.map((id) => [id, { state: 'on', missing: [] }]));

beforeEach(() => {
  mockRequest.mockReset();
  mockSaveOpen.mockReset();
  mockFiles.clear();
  mockAuth = { kind: 'signed_out' };
  mockFeatures = {};
  (router.push as jest.Mock).mockReset();
});

describe('switches and segment', () => {
  it('needs both the app switch and the public data switch, never the Boards flag', () => {
    expect(lib.collectionsAppOn(features(['design_collections_app', 'design_collections']))).toBe(
      true,
    );
    expect(lib.collectionsAppOn(features(['design_collections_app']))).toBe(false);
    expect(lib.collectionsAppOn(features(['design_collections', 'collections']))).toBe(false);
  });
});

describe('cards and labels (same as the web)', () => {
  it('speaks the title, the credit or "Made with Tatva AI", and the chips; never a price', () => {
    expect(lib.tileLabel(card())).toBe(
      'Sage L-shaped kitchen, Photo: Tatva Environment, 12 x 10 ft · Estimated, Japandi',
    );
    expect(lib.tileLabel(card({ made_with_ai: true, credit: null, chips: [] }))).toBe(
      'Sage L-shaped kitchen, Made with Tatva AI',
    );
  });

  it('saves a library design or a professional photo; a Tatva AI concept has no save', () => {
    expect(lib.saveTarget(card())).toMatchObject({
      libraryDesignId: '00000000-0000-4000-8000-0000000000d1',
    });
    expect(
      lib.saveTarget(
        card({
          source: 'professional',
          portfolio_image_id: '00000000-0000-4000-8000-0000000000e1',
        }),
      ),
    ).toMatchObject({
      portfolioImageId: '00000000-0000-4000-8000-0000000000e1',
    });
    expect(lib.saveTarget(card({ source: 'ai_concept', made_with_ai: true }))).toBeNull();
  });
});

describe('Design Library: light pictures', () => {
  it('takes the light sizes only when they exist, the smaller one when it is sharp enough', () => {
    const picture = { width: 1200, height: 1600, light: true };
    expect(lib.tileVariant({ picture }, 360)).toBe('w400');
    expect(lib.tileVariant({ picture }, 540)).toBe('w800');
    expect(lib.tileVariant({ picture: { ...picture, light: false } }, 360)).toBe('thumb');
    expect(lib.tileVariant({}, 360)).toBe('thumb');
  });
});

describe('filters to the query and back', () => {
  it('round-trips, drops unknown values, and removes chips one by one', () => {
    const f = {
      style: ['japandi', 'boho'],
      colour: ['greens'],
      hide_ai: true as const,
      sort: 'newest' as const,
    };
    const q = lib.toQuery(f);
    expect(q).toBe('style=boho&style=japandi&colour=greens&hide_ai=true&sort=newest&limit=24');
    expect(lib.fromQuery(`${q}&style=Bad%20Value&max_price=9`)).toEqual({
      style: ['boho', 'japandi'],
      colour: ['greens'],
      hide_ai: true,
      sort: 'newest',
    });
    expect(lib.filterCount(f)).toBe(4);
    const chips = lib.activeChips(f);
    expect(chips.map((c) => c.label)).toEqual(['japandi', 'boho', 'greens', 'No Tatva AI images']);
    expect(lib.removeChip(f, 'style', 'boho')).toMatchObject({ style: ['japandi'] });
    expect(lib.removeChip({ hide_ai: true }, 'hide_ai', 'true')).toEqual({});
  });

  it('carries typed words as a removable chip, not counted as a filter', () => {
    const f = { q: 'velvet sofa', style: ['boho'] };
    expect(lib.toQuery(f)).toBe('style=boho&q=velvet+sofa&limit=24');
    expect(lib.fromQuery('q=%20velvet%20sofa%20')).toEqual({ q: 'velvet sofa' });
    expect(lib.filterCount(f)).toBe(1);
    expect(lib.removeChip(f, 'q', 'velvet sofa')).toEqual({ style: ['boho'] });
  });
});

describe('offline first page (24 hours)', () => {
  const page = {
    data: [card()],
    next_cursor: null,
    facets: { nodes: [], style: [], colour: [], material: [] },
    page_count: null,
  };

  it('keeps the first page and shows it offline; later pages are never cached; gone after 24 hours', async () => {
    mockRequest.mockResolvedValueOnce(page);
    expect((await lib.loadItems('kitchens', {}, null)).offline).toBe(false);
    mockRequest.mockRejectedValueOnce(new Error('offline'));
    const offline = await lib.loadItems('kitchens', {}, null);
    expect(offline).toMatchObject({ offline: true, page: { data: [{ id: card().id }] } });
    mockRequest.mockRejectedValueOnce(new Error('offline'));
    await expect(lib.loadItems('kitchens', {}, 'cursor-2')).rejects.toThrow('offline');
    const now = Date.now();
    const spy = jest.spyOn(Date, 'now').mockReturnValue(now + 24 * 60 * 60 * 1000 + 1);
    mockRequest.mockRejectedValueOnce(new Error('offline'));
    await expect(lib.loadItems('kitchens', {}, null)).rejects.toThrow('offline');
    spy.mockRestore();
  });
});

describe('deep links mirror the web', () => {
  it('a design opens at /designs/{id}; the web address carries the slug', () => {
    expect(lib.designHref(card().id)).toBe('/designs/00000000-0000-4000-8000-0000000000a1');
    expect(lib.webDesignPath(card())).toBe(
      '/designs/00000000-0000-4000-8000-0000000000a1/sage-l-shaped-kitchen',
    );
  });

  it('the design route reads the id from /designs/{id} and /designs/{id}/{slug}', () => {
    const src = readFileSync(join(__dirname, '../../app/designs/[...path].tsx'), 'utf8');
    expect(src).toContain('Array.isArray(path) ? path[0] : path');
  });
});

describe('design detail', () => {
  const detail = (o: Partial<CollectionItemDetail> = {}): CollectionItemDetail => ({
    item: card(),
    summary: null,
    collection: { slug: 'kitchens', title: 'Kitchens' },
    nodes: [{ path: 'rooms/kitchen', title: 'Kitchen' }],
    spec: [
      { key: 'layout', label: 'Layout', value: 'L-shaped', state: 'staff' },
      { key: 'room_size', label: 'Room size', value: '12 x 10 ft', state: 'staff' },
    ],
    label: 'Photo: Tatva Environment',
    similar: [],
    ...o,
  });

  it('shows the spec block with sizes Estimated, the credit, Save and Share; no Open in Studio', async () => {
    mockRequest.mockResolvedValue(detail());
    wrap(<DesignScreen id={card().id} />);
    await flush();
    expect(screen.getByText('12 x 10 ft · Estimated')).toBeTruthy();
    expect(screen.getByText('Photo: Tatva Environment')).toBeTruthy();
    expect(screen.queryByText('Open in Studio')).toBeNull();
    fireEvent.press(screen.getByText('Save'));
    expect(mockSaveOpen).toHaveBeenCalledWith(
      expect.objectContaining({ libraryDesignId: card().design_id }),
    );
    // A signed-out save goes through sign-in and comes back to this design (useSaveToBoard's returnTo).
    expect(mockReturnTo).toBe(`/designs/${card().id}`);
  });

  it('a Tatva AI concept says "Made with Tatva AI" and has no Save; an empty spec draws no block', async () => {
    mockRequest.mockResolvedValue(
      detail({ item: card({ source: 'ai_concept', made_with_ai: true, credit: null }), spec: [] }),
    );
    wrap(<DesignScreen id={card().id} />);
    await flush();
    expect(screen.getByTestId('made-with-ai')).toBeTruthy();
    expect(screen.queryByText('Save')).toBeNull();
    expect(screen.queryByTestId('spec')).toBeNull();
  });

  it("SMC-07: says what the picture's file declared; a Tatva AI concept keeps its own mark", async () => {
    mockRequest.mockResolvedValue(detail({ declared_ai: 'other_tool' }));
    wrap(<DesignScreen id={card().id} />);
    await flush();
    expect(screen.getByText('Photo: Tatva Environment')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Made with AI by another tool' })).toBeTruthy();
    screen.unmount();
    mockRequest.mockResolvedValue(
      detail({
        item: card({ source: 'ai_concept', made_with_ai: true, credit: null }),
        declared_ai: 'tatva_ai',
      }),
    );
    wrap(<DesignScreen id={card().id} />);
    await flush();
    expect(screen.getByTestId('made-with-ai')).toBeTruthy();
    expect(screen.queryByTestId('declared-ai')).toBeNull();
  });

  it('offers "Use in Tatva AI" only for an allowed picture, to a homeowner, with the designer on', async () => {
    const home = { kind: 'signed_in', me: { active_role: 'homeowner' } };
    const pro = { kind: 'signed_in', me: { active_role: 'professional' } };
    const on = features(['ai', 'ai_workspace', 'mvx_ai_designer_entry']);
    const cases: [object, object, boolean, boolean][] = [
      [home, on, true, true],
      [home, on, false, false],
      [home, features(['ai', 'ai_workspace']), true, false],
      [pro, on, true, false],
      [{ kind: 'signed_out' }, on, true, false],
    ];
    for (const [auth, flags, allowed, shown] of cases) {
      mockAuth = auth;
      mockFeatures = flags;
      mockRequest.mockResolvedValue(detail(allowed ? { ai_reference: true } : {}));
      const view = wrap(<DesignScreen id={card().id} />);
      await flush();
      expect(!!screen.queryByTestId('use-in-tatva-ai')).toBe(shown);
      if (shown) {
        fireEvent.press(screen.getByTestId('use-in-tatva-ai'));
        expect(router.push).toHaveBeenCalledWith(`/ai/designer?library=${card().id}`);
      }
      view.unmount();
    }
  });

  it('an item no longer shown says so', async () => {
    mockRequest.mockRejectedValue(new ApiError('COLLECTION_ITEM_NOT_FOUND', 404, 'r'));
    wrap(<DesignScreen id={card().id} />);
    await flush();
    expect(screen.getByText('No longer available')).toBeTruthy();
  });
});

describe('collections home: covers', () => {
  const home = {
    sections: [
      {
        key: 'collections',
        title: 'Collections',
        items: [],
        tiles: [
          { path: 'c/luxury', title: 'Luxury homes', item_count: 14 },
          { path: 'c/plain', title: 'Plain rooms', item_count: 13 },
        ],
        href: null,
      },
    ],
  };
  const serve = (list: () => Promise<unknown>) =>
    mockRequest.mockImplementation((path: string) =>
      path === '/collections/home'
        ? Promise.resolve(home)
        : path === '/taxonomy/nodes'
          ? Promise.resolve({ data: [], retired: [] })
          : path.startsWith('/collections?')
            ? list()
            : Promise.resolve({}),
    );

  it('shows the cover of a collection that has one, and words only for one that has none', async () => {
    serve(() =>
      Promise.resolve({
        data: [
          { slug: 'luxury', cover_file_id: '00000000-0000-4000-8000-0000000000f1' },
          { slug: 'plain', cover_file_id: null },
        ],
      }),
    );
    wrap(<CollectionsHomeView />);
    expect(
      await screen.findByTestId('cover-c/luxury', { includeHiddenElements: true }),
    ).toBeTruthy();
    expect(screen.queryByTestId('cover-c/plain', { includeHiddenElements: true })).toBeNull();
    fireEvent.press(screen.getByLabelText('Luxury homes, 14 designs'));
    expect(router.push).toHaveBeenCalledWith('/collections/c/luxury');
  });

  it('leads with the whole library and folds a long list of covers', async () => {
    const tiles = [
      { path: 'c/all-designs', title: 'All designs', item_count: 1180 },
      ...Array.from({ length: 12 }, (_, i) => ({
        path: `c/set-${i}`,
        title: `Set ${i}`,
        item_count: 12,
      })),
    ];
    mockRequest.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/collections/home'
          ? { sections: [{ ...home.sections[0], tiles }] }
          : path === '/taxonomy/nodes'
            ? { data: [{ id: 'n1', kind: 'rooms', path: 'rooms/kitchen', title: 'Kitchen' }] }
            : path.includes('kind=taxonomy')
              ? {
                  data: [
                    {
                      slug: 'rooms-kitchen',
                      node_path: 'rooms/kitchen',
                      cover_file_id: '00000000-0000-4000-8000-0000000000f2',
                    },
                  ],
                  next_cursor: null,
                }
              : { data: [], next_cursor: null },
      ),
    );
    wrap(<CollectionsHomeView />);
    fireEvent.press(await screen.findByText('All designs'));
    expect(router.push).toHaveBeenCalledWith('/collections/c/all-designs');
    expect(
      await screen.findByTestId('cover-rooms/kitchen', { includeHiddenElements: true }),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Set 9, 12 designs')).toBeNull();
    fireEvent.press(screen.getByText('Show all 12'));
    expect(screen.getByLabelText('Set 9, 12 designs')).toBeTruthy();
  });

  it('still lists the collections when the covers cannot be read', async () => {
    serve(() => Promise.reject(new Error('down')));
    wrap(<CollectionsHomeView />);
    expect(await screen.findByLabelText('Plain rooms, 13 designs')).toBeTruthy();
    expect(screen.queryByTestId('cover-c/luxury', { includeHiddenElements: true })).toBeNull();
  });
});
