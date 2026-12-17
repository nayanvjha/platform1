import type { CanvasElement, CanvasTemplate } from '@tatva/contracts';
import { CANVAS_TEMPLATE_CATEGORIES } from '@tatva/contracts';
import { scene } from '@tatva/core';
import { describe, expect, it } from 'vitest';
import { change, fromServer, undoStep } from '../doc-state';
import {
  blankPage,
  cardName,
  CATEGORY_LABEL,
  customPage,
  filled,
  filterOptions,
  filterTemplates,
  hasPlaces,
  matchWords,
  NO_FILTER,
  pageOps,
  placeWords,
} from './template-model';

/** SMC-02 web rules. Every template here is a TEST FIXTURE. */
const t = (o: Partial<CanvasTemplate>): CanvasTemplate => ({
  id: o.title ?? 'x',
  title: 'Calm living room',
  category: 'living',
  styles: [{ slug: 'japandi', name: 'Japandi' }],
  room_types: ['living'],
  page: scene.artboard('a4'),
  slot_count: 3,
  ...o,
});
const el = (id: string, o: Partial<CanvasElement> = {}): CanvasElement => ({
  id,
  type: 'shape',
  parent_id: null,
  z: 1,
  x: 0,
  y: 0,
  w: 10,
  h: 10,
  rotation: 0,
  props: {},
  locked: false,
  version: 1,
  file_id: null,
  ...o,
});
const place = (id: string, kind_hint: string, placeholder = true) =>
  el(id, { type: 'frame', props: { slot: { kind_hint, order: 0, placeholder } } });

describe('finding a template', () => {
  const list = [
    t({ title: 'Calm living room' }),
    t({
      title: 'Warm kitchen',
      category: 'kitchen',
      room_types: ['kitchen', 'dining'],
      styles: [{ slug: 'modern-indian', name: 'Modern Indian' }],
    }),
    t({ title: 'Pitch', category: 'client_presentation', room_types: [], styles: [] }),
  ];
  const titles = (f: object) => filterTemplates(list, { ...NO_FILTER, ...f }).map((x) => x.title);

  it('filters by each choice and by words, in the order given', () => {
    expect(titles({})).toEqual(['Calm living room', 'Warm kitchen', 'Pitch']);
    expect(titles({ category: 'kitchen' })).toEqual(['Warm kitchen']);
    expect(titles({ room: 'dining' })).toEqual(['Warm kitchen']);
    expect(titles({ style: 'japandi' })).toEqual(['Calm living room']);
    expect(titles({ text: ' indian  KITCHEN ' })).toEqual(['Warm kitchen']);
    expect(titles({ category: 'kitchen', style: 'japandi' })).toEqual([]);
  });

  it('offers only choices that have a template', () => {
    const o = filterOptions(list);
    expect(o.categories).toEqual(['living', 'kitchen', 'client_presentation']);
    expect(o.rooms).toEqual(['living', 'kitchen', 'dining']);
    expect(o.styles.map((s) => s[0])).toEqual(['japandi', 'modern-indian']);
  });

  it('names a card by title, room and page, and says what it shares with a board', () => {
    expect(cardName(list[0]!)).toBe('Calm living room, Living room, A4 (210 x 297 mm)');
    expect(cardName(t({ title: 'Pitch', room_types: [], page: null }))).toBe('Pitch, Living room');
    expect(matchWords(list[0]!)).toBeNull();
    expect(matchWords(t({ matches: { styles: ['japandi'], rooms: ['living'] } }))).toBe(
      'Like your board: Japandi, Living room',
    );
    expect(Object.keys(CATEGORY_LABEL)).toEqual([...CANVAS_TEMPLATE_CATEGORIES]);
  });

  it('counts the places by kind', () => {
    const els = [place('a', 'image'), place('b', 'image'), place('c', 'text'), el('d')];
    expect(placeWords(els)).toBe('Places for 2 pictures and 1 text');
    expect(placeWords([el('d')])).toBeNull();
    expect(hasPlaces(scene.sceneFrom([place('a', 'image')]))).toBe(true);
    expect(hasPlaces(scene.sceneFrom([el('a', { type: 'frame' })]))).toBe(false);
  });
});

describe('filling the places', () => {
  const before = () =>
    fromServer(4, [
      place('p1', 'image'),
      el('stand-in', { type: 'image', parent_id: 'p1' }),
      place('p2', 'image'),
      el('left', { type: 'image', parent_id: 'p2' }),
      el('mine', { x: 500 }),
    ]);
  const result = {
    version: 5,
    merged: false,
    elements: [
      place('p1', 'image', false),
      el('new', { type: 'image', parent_id: 'p1', file_id: 'f', props: { file_id: 'f' } }),
    ],
  };

  it('changes only the filled places, and one undo brings the template back', () => {
    const start = before();
    const s = filled(start, ['p1'], result);
    expect([...s.scene.keys()].sort()).toEqual(['left', 'mine', 'new', 'p1', 'p2']);
    expect(s.version).toBe(5);
    expect(s.pending).toEqual([]);
    const back = undoStep(s);
    const plain = (m: scene.Scene) =>
      [...m.values()].map(({ version: _v, ...e }) => e).sort((a, b) => (a.id < b.id ? -1 : 1));
    expect(plain(back.scene)).toEqual(plain(start.scene));
    // What undo sends to the server brings the stand-in back under its own id (PR 224).
    expect(back.pending.map((o) => o.op).sort()).toEqual(['create', 'delete', 'update']);
  });

  it('keeps a change that was made here and not saved yet', () => {
    const s = change(before(), [{ op: 'update', id: 'mine', fields: { x: 9 } }]);
    const after = filled(s, ['p1'], result);
    expect(after.scene.get('mine')!.x).toBe(9);
    expect(after.pending).toHaveLength(1);
    // Sent on the version it was made on, so a clash with the fill is seen by the server.
    expect(after.version).toBe(4);
    expect(filled({ ...s, pending: [], sending: s.pending }, ['p1'], result).version).toBe(4);
  });
});

describe('page sizes', () => {
  it('cuts the frame and keeps its other properties', () => {
    const f = {
      ...scene.sceneFrom([el('f', { type: 'frame', props: { name: 'Page' } })]).get('f')!,
    };
    const [op] = pageOps(f, scene.artboard('square'));
    const after = scene.applyOps(scene.sceneFrom([f]), [op!]).get('f')!;
    expect(after.props.name).toBe('Page');
    expect(scene.pageOf(after)).toEqual(scene.artboard('square'));
    const blank = blankPage('b', scene.artboard('r9x16'));
    const made = scene.applyOps(new Map(), [blank]).get('b')!;
    expect(scene.pageOf(made)).toEqual(scene.artboard('r9x16'));
  });

  it('takes a custom size in range and says what is wrong otherwise', () => {
    expect(customPage('300', ' 120.5 ')).toEqual({
      page: { preset: 'custom', width_mm: 300, height_mm: 120.5 },
    });
    expect(customPage('49', '100')).toEqual({
      error: 'Width must be between 50 and 2000 mm',
      field: 'width',
    });
    expect(customPage('', '100')).toMatchObject({ field: 'width' });
    expect(customPage('100', 'abc')).toEqual({
      error: 'Height must be between 50 and 2000 mm',
      field: 'height',
    });
  });
});
