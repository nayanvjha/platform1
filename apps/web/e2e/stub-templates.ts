/**
 * SMC-02: board templates for the canvas run (STUB_CANVAS=on). TEST FIXTURES only: every name is
 * invented and nothing here is a Tatva template. Documents live in the caller's memory.
 */
type El = Record<string, unknown> & { id: string };
type Docs = Map<string, { title: string; version: number; els: Map<string, El> }>;
type Answer = { status: number; body: unknown };

const uid = (n: number) => `00000000-0000-4000-8000-0000005c${String(n).padStart(4, '0')}`;
const BOARD = uid(9001);
const pt = (mm: number) => (mm / 25.4) * 72;

const PAGES = {
  r16x9: [338.67, 190.5],
  a4: [210, 297],
  square: [200, 200],
  r2x3: [200, 300],
} as const;

interface Fixture {
  id: string;
  title: string;
  category: string;
  styles: { slug: string; name: string }[];
  room_types: string[];
  preset: keyof typeof PAGES;
  colours: string[];
}
const JAPANDI = { slug: 'japandi', name: 'Japandi' };
const MODERN = { slug: 'modern-indian', name: 'Modern Indian' };
const FIXTURES: Fixture[] = [
  ['Calm living room', 'living', [JAPANDI], ['living'], 'r16x9', ['#c8b89a', '#6f7358', '#e8dfc8']],
  [
    'Warm modern bedroom',
    'bedroom',
    [MODERN],
    ['bedroom'],
    'a4',
    ['#b5543a', '#e8dfc8', '#7d5d2e'],
  ],
  ['Galley kitchen', 'kitchen', [MODERN], ['kitchen'], 'square', ['#f0ead6', '#6f7358', '#1e1d1a']],
  ['Pooja corner', 'living', [MODERN], ['pooja'], 'r2x3', ['#c9a87a', '#7d5d2e', '#f9f6ee']],
  ['Client pitch', 'client_presentation', [], [], 'r16x9', ['#1a3830', '#f0ead6', '#c9a87a']],
].map(([title, category, styles, room_types, preset, colours], i) => ({
  id: uid(i + 1),
  title,
  category,
  styles,
  room_types,
  preset,
  colours,
})) as Fixture[];

const page = (f: Fixture) => ({
  preset: f.preset,
  width_mm: PAGES[f.preset][0],
  height_mm: PAGES[f.preset][1],
});

/** One page: a heading, one large place and a row of three colour places with stand-ins. */
function elements(f: Fixture, newId: (n: number) => string): El[] {
  const [w, h] = [pt(page(f).width_mm), pt(page(f).height_mm)];
  const m = w * 0.06;
  const base = { rotation: 0, locked: false, version: 1, file_id: null };
  const frame = newId(0);
  const row = h * 0.2;
  const third = (w - m * 4) / 3;
  const slot = (n: number, kind_hint: string, box: object, stand: object): El[] => [
    {
      ...base,
      id: newId(n),
      type: 'frame',
      parent_id: frame,
      z: n,
      ...box,
      props: { slot: { kind_hint, order: n, placeholder: true } },
    },
    { ...base, id: newId(n + 50), type: 'swatch', parent_id: newId(n), z: 1, x: 0, y: 0, ...stand },
  ];
  const big = { x: m, y: h * 0.2, w: w - m * 2, h: h * 0.5 };
  return [
    {
      ...base,
      id: frame,
      type: 'frame',
      parent_id: null,
      z: 1,
      x: 0,
      y: 0,
      w,
      h,
      props: { name: 'Page 1', clip: true, fill: 'white', artboard: page(f) },
    },
    {
      ...base,
      id: newId(40),
      type: 'text',
      parent_id: frame,
      z: 1,
      x: m,
      y: h * 0.06,
      w: w - m * 2,
      h: h * 0.1,
      props: { text: f.title, size: 'xl', font: 'display', colour: 'ink' },
    },
    ...slot(2, 'colour_swatch', big, {
      w: big.w,
      h: big.h,
      props: { name: 'Main colour', hex: f.colours[0] },
    }),
    ...f.colours.flatMap((hex, i) =>
      slot(
        3 + i,
        'colour_swatch',
        { x: m + i * (third + m), y: h * 0.74, w: third, h: row },
        { w: third, h: row, props: { name: `Colour ${i + 1}`, hex } },
      ),
    ),
  ];
}

const card = (f: Fixture, board: boolean) => ({
  id: f.id,
  title: f.title,
  category: f.category,
  styles: f.styles,
  room_types: f.room_types,
  page: page(f),
  slot_count: 4,
  ...(board
    ? {
        matches: {
          styles: f.styles.some((s) => s.slug === 'modern-indian') ? ['modern-indian'] : [],
          rooms: f.room_types.filter((r) => r === 'kitchen'),
        },
      }
    : {}),
});

export function templateStub(docs: Docs, url: URL, method: string, body: unknown): Answer | null {
  const p = url.pathname.replace('/api/v1', '');
  if (p === '/boards' && method === 'GET')
    return {
      status: 200,
      body: {
        data: [
          {
            id: BOARD,
            name: 'Kitchen ideas',
            room_type: 'kitchen',
            cover: null,
            cover_kind: 'swatches',
            cover_swatches: [],
            thumbs: [],
            item_count: 3,
            tag: null,
            last_edited_at: '2026-12-01T06:00:00.000Z',
          },
        ],
        next_cursor: null,
      },
    };
  if (p === '/canvas/templates' && method === 'GET') {
    const board = !!url.searchParams.get('board_id');
    const score = (f: Fixture) => {
      const m = card(f, true).matches!;
      return m.styles.length * 10 + m.rooms.length;
    };
    const list = board ? [...FIXTURES].sort((a, b) => score(b) - score(a)) : FIXTURES;
    return { status: 200, body: { data: list.map((f) => card(f, board)) } };
  }
  const one = /^\/canvas\/templates\/([0-9a-f-]{36})(\/apply)?$/.exec(p);
  const f = one ? FIXTURES.find((x) => x.id === one[1]) : undefined;
  if (f && !one![2] && method === 'GET')
    return {
      status: 200,
      body: { template: card(f, false), elements: elements(f, (n) => uid(1000 + n)) },
    };
  if (f && one![2] && method === 'POST') {
    const id = crypto.randomUUID();
    const ids = new Map<number, string>();
    const els = elements(f, (n) => {
      if (!ids.has(n)) ids.set(n, crypto.randomUUID());
      return ids.get(n)!;
    });
    docs.set(id, { title: f.title, version: 1, els: new Map(els.map((e) => [e.id, e])) });
    return {
      status: 201,
      body: {
        id,
        project_id: null,
        title: f.title,
        kind: 'infinite',
        source_board_id: null,
        version: 1,
        role: 'owner',
        element_count: els.length,
        updated_at: '2026-12-01T06:00:00.000Z',
      },
    };
  }
  const fill = /^\/canvas\/documents\/([0-9a-f-]{36})\/fill-from-board$/.exec(p);
  const d = fill ? docs.get(fill[1]!) : undefined;
  if (d) {
    const open = [...d.els.values()]
      .filter((e) => (e.props as { slot?: { placeholder?: boolean } }).slot?.placeholder)
      .sort(
        (a, b) =>
          (a.props as { slot: { order: number } }).slot.order -
          (b.props as { slot: { order: number } }).slot.order,
      );
    const colours = ['#a3b18a', '#b5543a', '#e8dfc8'];
    const now = open.slice(0, colours.length);
    const assignments = now.map((e, i) => ({ slot_id: e.id, item_id: uid(9100 + i) }));
    const answer = { assignments, slots_left: open.length - now.length };
    if (!(body as { apply: boolean }).apply || !now.length)
      return { status: 200, body: { ...answer, result: null } };
    d.version += 1;
    const wrote = now.flatMap((e, i) => {
      for (const c of [...d.els.values()]) if (c.parent_id === e.id) d.els.delete(c.id);
      const slot = (e.props as { slot: object }).slot;
      const place = { ...e, props: { ...e.props!, slot: { ...slot, placeholder: false } } };
      const piece: El = {
        id: crypto.randomUUID(),
        type: 'swatch',
        parent_id: e.id,
        z: 1,
        x: 0,
        y: 0,
        w: e.w,
        h: e.h,
        rotation: 0,
        locked: false,
        version: d.version,
        file_id: null,
        props: { name: ['Sage', 'Terracotta', 'Chalk'][i], hex: colours[i] },
      };
      d.els.set(e.id, place);
      d.els.set(piece.id, piece);
      return [place, piece];
    });
    return {
      status: 200,
      body: { ...answer, result: { version: d.version, merged: false, elements: wrote } },
    };
  }
  return null;
}

/** The same five for staff: one live, one draft ready to publish, one with something to fix. */
export function adminTemplates(): Record<string, unknown> {
  const admin = (f: Fixture, i: number) => ({
    ...card(f, false),
    status: i === 1 || i === 2 ? 'draft' : 'published',
    problems: i === 2 ? ['no_slot', 'picture_without_licence'] : [],
    published_at: i === 1 || i === 2 ? null : '2026-12-02T06:00:00.000Z',
    updated_at: '2026-12-01T06:00:00.000Z',
  });
  const reads: Record<string, unknown> = {
    '/api/v1/admin/canvas/templates': { data: FIXTURES.map(admin) },
  };
  FIXTURES.forEach((f, i) => {
    reads[`/api/v1/admin/canvas/templates/${f.id}`] = {
      template: admin(f, i),
      elements: elements(f, (n) => uid(1000 + n)),
    };
  });
  return reads;
}
