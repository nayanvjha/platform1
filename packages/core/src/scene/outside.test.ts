import { describe, expect, it } from 'vitest';
import { hasTatvaAiItem, isTatvaAiItem, outside, ownPhotoCount } from './outside';

const el = (id: string, type: string, props: Record<string, unknown> = {}, more = {}) =>
  ({ id, type, parent_id: null, props, ...more }) as never;
const ids = (els: { id: string }[]) => els.map((e) => e.id);

describe('what a moodboard shows outside its editor', () => {
  it('leaves out hidden layers, notes and empty places, with what is inside them', () => {
    const els = [
      el('page', 'frame'),
      el('hidden', 'group', {}, { hidden: true }),
      el('in-hidden', 'product', {}, { parent_id: 'hidden' }),
      el('deep', 'text', {}, { parent_id: 'in-hidden' }),
      el('note', 'sticky', { text: 'The builder is late' }, { parent_id: 'page' }),
      el('empty', 'frame', { slot: { kind_hint: 'image' } }, { parent_id: 'page' }),
      el('note-only', 'frame', { slot: { kind_hint: 'text' } }, { parent_id: 'page' }),
      el('n2', 'sticky', {}, { parent_id: 'note-only' }),
      el('filled', 'frame', { slot: { kind_hint: 'image' } }, { parent_id: 'page' }),
      el('pic', 'image', {}, { parent_id: 'filled' }),
    ];
    expect(ids(outside(els))).toEqual(['page', 'filled', 'pic']);
  });
  it('leaves out a note pinned to an item, with its words and its line, and keeps the item', () => {
    const els = [
      el('sofa', 'product'),
      el('pinned', 'group', { callout_for: 'sofa' }),
      el('words', 'text', { text: 'The builder is late' }, { parent_id: 'pinned' }),
      el('line', 'line', {}, { parent_id: 'pinned' }),
      el('set', 'group', { name: 'Seating' }),
      el('title', 'text', { text: 'Living room' }, { parent_id: 'set' }),
    ];
    expect(ids(outside(els))).toEqual(['sofa', 'set', 'title']);
  });
  it('keeps own photos unless told not to, and never treats a Tatva AI picture as one', () => {
    const els = [
      el('own', 'image', { source: { kind: 'upload' } }),
      el('ai', 'image', { source: { kind: 'project_asset' }, made_with_ai: true }),
      el('saved', 'image', { source: { kind: 'collection_item' } }),
    ];
    expect(ownPhotoCount(els)).toBe(1);
    expect(ids(outside(els))).toEqual(['own', 'ai', 'saved']);
    expect(ids(outside(els, { photos: false }))).toEqual(['ai', 'saved']);
  });
  it('counts an own photo wherever it was added from', () => {
    const own = [
      el('board', 'image', { source: { kind: 'board_item' } }),
      el('before', 'image', { source: { kind: 'redesign_version' }, made_with_ai: false }),
      el('suggested', 'image', { source: { kind: 'board_item' }, suggested: 'tatva_ai' }),
      el('older', 'image', { file_id: 'f' }),
    ];
    const others = [
      el('design', 'image', { source: { kind: 'redesign_version' }, made_with_ai: true }),
      el('idea', 'image', { source: { kind: 'board_item' }, credit: 'A', credit_locked: true }),
      el('place', 'image', {}),
    ];
    expect(ownPhotoCount([...own, ...others])).toBe(own.length);
    expect(ids(outside([...own, ...others], { photos: false }))).toEqual(ids(others));
  });
  it('knows every kind of Tatva AI item', () => {
    expect(isTatvaAiItem(el('a', 'image', { made_with_ai: true }))).toBe(true);
    expect(isTatvaAiItem(el('b', 'frame', { generated: { run_id: 'x' } }))).toBe(true);
    expect(isTatvaAiItem(el('c', 'swatch', { suggested: 'tatva_ai' }))).toBe(true);
    expect(hasTatvaAiItem([el('d', 'image', { made_with_ai: false })])).toBe(false);
  });
});
