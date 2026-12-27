import { describe, expect, it } from 'vitest';
import type { SceneElement } from './index';
import { swatchesToShare } from './swatches';

const el = (id: string, type: string, parent_id: string | null = null, hidden = false) =>
  ({ id, type, parent_id, hidden }) as unknown as SceneElement;
const sc = new Map(
  [
    el('row', 'group'),
    el('a', 'swatch', 'row'),
    el('b', 'swatch', 'row'),
    el('lone', 'swatch'),
    el('gone', 'swatch', null, true),
    el('photo', 'image'),
  ].map((e) => [e.id, e]),
);

describe('swatchesToShare (MB-05 FR-7)', () => {
  it('shares the row a chosen colour is in, a chosen colour on its own, or every colour', () => {
    expect(swatchesToShare(sc, ['a'])).toEqual(['a', 'b']);
    expect(swatchesToShare(sc, ['row'])).toEqual(['a', 'b']);
    expect(swatchesToShare(sc, ['lone'])).toEqual(['lone']);
    expect(swatchesToShare(sc, ['photo'])).toEqual(['a', 'b', 'lone']);
    expect(swatchesToShare(sc, [])).toEqual(['a', 'b', 'lone']);
    expect(swatchesToShare(new Map(), [])).toEqual([]);
  });
});
