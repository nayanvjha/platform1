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
  it('knows every kind of Tatva AI item', () => {
    expect(isTatvaAiItem(el('a', 'image', { made_with_ai: true }))).toBe(true);
    expect(isTatvaAiItem(el('b', 'frame', { generated: { run_id: 'x' } }))).toBe(true);
    expect(isTatvaAiItem(el('c', 'swatch', { suggested: 'tatva_ai' }))).toBe(true);
    expect(hasTatvaAiItem([el('d', 'image', { made_with_ai: false })])).toBe(false);
  });
});
