import { describe, expect, it } from 'vitest';
import { deltaE, hexToLab } from '../colour';
import {
  BOARD_ESSENTIALS_DEFAULT,
  BOARD_FINDINGS_MAX,
  checkBoard,
  OFF_PALETTE_DELTA_E,
  type BoardCheckRules,
  type BoardElementFact,
  type BoardFacts,
  type BoardFileFact,
  type BoardProductFact,
} from './board-check';

const RULES: BoardCheckRules = {
  off_palette_delta_e: OFF_PALETTE_DELTA_E,
  phash_hamming_max: 6,
  essentials: BOARD_ESSENTIALS_DEFAULT,
};
const file = (o: Partial<BoardFileFact> = {}): BoardFileFact => ({
  source_kind: 'user_upload',
  rights_present: false,
  ...o,
});
const colour = (hex: string, weight = 1) => file({ colours: [{ hex, weight }] });
const image = (id: string, file_id: string, o: Partial<BoardElementFact> = {}) => ({
  id,
  type: 'image',
  file_id,
  ...o,
});
const product = (id: string, product_id: string, o: Partial<BoardElementFact> = {}) => ({
  id,
  type: 'product',
  product_id,
  ...o,
});
const swatch = (id: string, hex: string) => ({ id, type: 'swatch', hex });
const board = (
  elements: BoardElementFact[],
  files: Record<string, BoardFileFact> = {},
  products: Record<string, BoardProductFact> = {},
  room_type: string | null = null,
): BoardFacts => ({
  elements,
  files: new Map(Object.entries(files)),
  products: new Map(Object.entries(products)),
  room_type,
});
const run = (f: BoardFacts, r: Partial<BoardCheckRules> = {}) => checkBoard(f, { ...RULES, ...r });
const of = (f: BoardFacts, kind: string, r: Partial<BoardCheckRules> = {}) =>
  run(f, r).findings.filter((x) => x.kind === kind);

const SWATCHES = [swatch('s1', '#f0ead6'), swatch('s2', '#1a3830'), swatch('s3', '#c9a87a')];

describe('colours', () => {
  it('uses the swatches as the palette, and flags only above the threshold', () => {
    const d = deltaE(hexToLab('#3050d0'), hexToLab('#1a3830'));
    const all = ['#f0ead6', '#1a3830', '#c9a87a'].map((h) =>
      deltaE(hexToLab('#3050d0'), hexToLab(h)),
    );
    const nearest = Math.min(...all);
    expect(d).toBeGreaterThanOrEqual(nearest);
    const f = board([...SWATCHES, image('i1', 'f1')], { f1: colour('#3050d0') });
    expect(of(f, 'off_palette', { off_palette_delta_e: nearest - 0.01 })).toHaveLength(1);
    expect(of(f, 'off_palette', { off_palette_delta_e: nearest + 0.01 })).toHaveLength(0);
    const [finding] = of(f, 'off_palette');
    expect(finding).toMatchObject({
      element_ids: ['i1'],
      facts: {
        item_hex: '#3050d0',
        delta_e: Math.round(nearest * 10) / 10,
        palette_source: 'swatches',
      },
    });
  });

  it('compares with every swatch, not only the seven chips shown', () => {
    const many = [
      ...['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff', '#ffffff'],
      '#804020',
    ].map((hex, i) => swatch(`s${i}`, hex));
    const f = board([...many, image('i1', 'f1')], { f1: colour('#804020') });
    expect(run(f).palette).toHaveLength(7);
    expect(of(f, 'off_palette')).toEqual([]);
  });

  it('without swatches, the pictures make the palette by total weight', () => {
    const greys = ['#808080', '#f0f0f0', '#202020'];
    const elements = greys.flatMap((_, i) => [image(`a${i}`, `a${i}`), image(`b${i}`, `b${i}`)]);
    const files = Object.fromEntries(
      greys.flatMap((h, i) => [
        [`a${i}`, colour(h)],
        [`b${i}`, colour(h)],
      ]),
    );
    const r = run(board(elements, files));
    expect(r.palette_source).toBe('images');
    expect(r.palette.map((c) => c.hex).sort()).toEqual([...greys].sort());
    expect(r.checked).toContain('colours');
  });

  it('does not judge colours on a board with fewer than three coloured items', () => {
    const r = run(
      board([image('i1', 'f1'), image('i2', 'f2')], {
        f1: file({
          colours: [
            { hex: '#ff0000', weight: 0.5 },
            { hex: '#00ff00', weight: 0.3 },
            { hex: '#0000ff', weight: 0.2 },
          ],
        }),
        f2: colour('#ffffff'),
      }),
    );
    expect(r.checked).not.toContain('colours');
    expect(r.findings.filter((x) => x.kind === 'off_palette')).toEqual([]);
  });
});

describe('duplicates', () => {
  it('reports the copies of one file once, with every id', () => {
    const f = board([image('b', 'f1'), image('a', 'f1'), image('c', 'f1')], { f1: file() });
    expect(of(f, 'duplicate_image')).toEqual([
      {
        id: 'duplicate_image-1',
        kind: 'duplicate_image',
        element_ids: ['a', 'b', 'c'],
        facts: { match: 'same_file', copies: 3 },
      },
    ]);
  });

  it('reports a near picture at the threshold and not one bit above, also for negative hashes', () => {
    const at = (phash: string) =>
      of(
        board([image('a', 'f1'), image('b', 'f2')], {
          f1: file({ phash: '-1' }),
          f2: file({ phash }),
        }),
        'duplicate_image',
      );
    // -1 is 64 set bits; clearing the low 6 gives -64, the low 7 gives -128.
    expect(at('-64')[0]).toMatchObject({
      element_ids: ['a', 'b'],
      facts: { match: 'near', hamming: 6, threshold: 6 },
    });
    expect(at('-128')).toEqual([]);
    // The high half counts as well: -1 and 4294967295 differ in the top 32 bits.
    expect(at('4294967295')).toEqual([]);
  });
});

describe('essentials', () => {
  const facts = (elements: BoardElementFact[]) =>
    board(elements, {}, { sofa: { category: 'sofa', visible: true } }, 'living');

  it('a living room with a sofa misses the rug, and says lighting cannot be checked', () => {
    const r = run(facts([product('p1', 'sofa')]));
    expect(
      r.findings.filter((x) => x.kind === 'missing_essential').map((x) => x.facts.slot),
    ).toEqual(['rug', 'storage']);
    expect(
      r.findings.filter((x) => x.kind === 'cannot_check_essential').map((x) => x.facts.slot),
    ).toEqual(['lighting']);
    expect(r).toMatchObject({ counted: 1, not_counted: 0 });
  });

  it('never counts a picture, a swatch or words toward an essential', () => {
    const r = run(facts([image('i1', 'f1'), swatch('s1', '#ffffff'), { id: 't', type: 'text' }]));
    expect(r).toMatchObject({ counted: 0, not_counted: 3 });
    expect(r.findings.filter((x) => x.kind === 'missing_essential')).toHaveLength(3);
  });

  it('checks no essentials without a room, or for a room with no list', () => {
    expect(run(board([product('p', 'x')])).checked).not.toContain('essentials');
    expect(run(board([], {}, {}, 'other')).checked).not.toContain('essentials');
  });
});

describe('credit, labels and the catalogue', () => {
  it('asks for a credit on a picture from someone else, never on the member’s own', () => {
    const f = board(
      [
        image('idea', 'f1', { third_party: true }),
        image('credited', 'f2', { third_party: true, credit: 'Asha Rao' }),
        image('own', 'f3'),
        image('tatva', 'f4', { third_party: true }),
        image('library', 'f5'),
      ],
      {
        f1: file(),
        f2: file(),
        f3: file(),
        f4: file({ source_kind: 'tatva_owned', rights_present: true }),
        f5: file({ source_kind: 'licensed', rights_present: true }),
      },
    );
    expect(of(f, 'no_credit').map((x) => [x.element_ids[0], x.facts.reason])).toEqual([
      ['idea', 'credit'],
      ['library', 'credit'],
    ]);
  });

  it('reports a licensed file with no rights record', () => {
    const f = board([image('i', 'f')], { f: file({ source_kind: 'licensed' }) });
    expect(of(f, 'no_credit')[0]!.facts).toEqual({ reason: 'rights', source_kind: 'licensed' });
  });

  it('reports a Tatva AI picture without its label, and another tool’s only when declared', () => {
    const f = board(
      [
        image('a', 'ai'),
        image('b', 'ai', { made_with_ai: true }),
        image('c', 'own', { generated: true }),
        image('d', 'other'),
        image('e', 'own'),
      ],
      {
        ai: file({ source_kind: 'ai_output' }),
        own: file(),
        other: file({ declared_ai: true }),
      },
    );
    expect(of(f, 'tatva_ai_unlabelled').map((x) => x.element_ids)).toEqual([['a'], ['c']]);
    expect(of(f, 'declared_ai_unlabelled').map((x) => x.element_ids)).toEqual([['d']]);
  });

  it('reports a retired product and a withdrawn picture', () => {
    const f = board(
      [
        product('p1', 'gone'),
        product('p2', 'unknown'),
        product('p3', 'ok', { picture_withdrawn: true }),
        product('p4', 'ok'),
      ],
      {},
      {
        gone: { category: 'sofa', visible: false },
        ok: { category: 'sofa', visible: true },
      },
    );
    expect(of(f, 'product_unavailable').map((x) => [x.element_ids[0], x.facts.reason])).toEqual([
      ['p1', 'not_listed'],
      ['p2', 'not_listed'],
      ['p3', 'picture'],
    ]);
  });
});

describe('decoration (AC-V3-1, AC-V3-2)', () => {
  for (const [form, tape] of [
    ['by type', { type: 'decor' }],
    ['by prop', { type: 'image', decor: true }],
  ] as const)
    it(`leaves tape ${form} out of colours, duplicates and essentials, and still checks the framed picture`, () => {
      const tapes = ['t1', 't2', 't3'].map((id) => ({ id, file_id: 'tape', ...tape }));
      const r = run(
        board(
          [...SWATCHES, ...tapes, image('framed', 'photo', { frame_style: 'oak' })],
          {
            tape: file({
              source_kind: 'tatva_owned',
              rights_present: true,
              colours: [{ hex: '#ff00ff', weight: 1 }],
            }),
            photo: colour('#3050d0'),
          },
          {},
          'living',
        ),
      );
      expect(r.findings.filter((x) => x.kind === 'duplicate_image')).toEqual([]);
      expect(r.findings.filter((x) => x.kind === 'off_palette').map((x) => x.element_ids)).toEqual([
        ['framed'],
      ]);
      expect(r).toMatchObject({ counted: 0, not_counted: 4 });
    });

  it('a decoration file with no rights record raises the licence finding', () => {
    const f = board([{ id: 't', type: 'decor', file_id: 'f' }], { f: file() });
    expect(of(f, 'no_credit')[0]).toMatchObject({
      element_ids: ['t'],
      facts: { reason: 'rights' },
    });
  });
});

describe('the result', () => {
  it('leaves out hidden items and items inside a hidden frame', () => {
    const f = board(
      [
        { id: 'frame', type: 'frame', hidden: true },
        image('a', 'f1', { parent_id: 'frame' }),
        image('b', 'f1'),
        image('c', 'f1', { hidden: true }),
      ],
      { f1: file() },
    );
    expect(run(f).findings).toEqual([]);
  });

  it('is the same whatever order the rows arrive in, has no score, and changes nothing it was given', () => {
    const elements = [image('b', 'f1'), image('a', 'f1'), product('p', 'gone'), ...SWATCHES];
    const files = { f1: colour('#3050d0') };
    const products = { gone: { category: null, visible: false } };
    const before = JSON.stringify(elements);
    const one = run(board(elements, files, products, 'living'));
    const two = run(board([...elements].reverse(), files, products, 'living'));
    expect(two).toEqual(one);
    expect(JSON.stringify(elements)).toBe(before);
    expect(JSON.stringify(one)).not.toMatch(/score/i);
    expect(new Set(one.findings.map((x) => x.id)).size).toBe(one.findings.length);
  });

  it('says how many findings were left out above the limit', () => {
    const n = BOARD_FINDINGS_MAX + 5;
    const r = run(board(Array.from({ length: n }, (_, i) => product(`p${i}`, `x${i}`))));
    expect(r.findings).toHaveLength(BOARD_FINDINGS_MAX);
    expect(r.left_out).toBe(5);
  });
});
