import { describe, expect, it } from 'vitest';
import {
  LOOKS_COPY,
  LOOKS_FIRST,
  ROOM_PRESETS,
  STYLE_SPECS,
  allLooks,
  applyRoomPreset,
  encodeHitGrid,
  firstLooks,
  gridCovered,
  protectedKeepItems,
} from './index';

describe('AI-03 looks', () => {
  it('shows every look from its own spec, tested first, and never calls one tested by itself', () => {
    expect(allLooks([]).every((l) => l.early)).toBe(true);
    const looks = allLooks(['japandi']);
    expect(looks).toHaveLength(STYLE_SPECS.length);
    expect(looks[0]).toMatchObject({ slug: 'japandi', early: false });
    for (const l of looks) {
      const spec = STYLE_SPECS.find((s) => s.slug === l.slug)!;
      expect(l.strip).toEqual(spec.palette.slice(0, 5));
      expect(spec.summary.startsWith(l.summary)).toBe(true);
      expect(l.notWith).toBe(spec.avoid.slice(0, 2).join(', '));
      expect(l.furniture).toHaveLength(3);
      expect(l.lighting).toHaveLength(2);
      expect(l.materials.length).toBeLessThanOrEqual(6);
      expect(l.label).toContain(l.early ? ', early, best for ' : ', tested, best for ');
    }
  });

  it('the first row always holds the chosen look', () => {
    const looks = allLooks([]);
    const last = looks.at(-1)!;
    expect(firstLooks(looks, null)).toEqual(looks.slice(0, LOOKS_FIRST));
    const row = firstLooks(looks, last.slug);
    expect(row).toHaveLength(LOOKS_FIRST);
    expect(row[0]).toBe(last);
  });

  it('AC-7: no price anywhere in the copy or the looks', () => {
    const all = JSON.stringify([
      Object.values(LOOKS_COPY).map((v) => (typeof v === 'function' ? v(5 as never) : v)),
      allLooks([]),
    ]);
    expect(all).not.toMatch(/₹|\bRs\b|rupee|lakh/i);
    expect(all).not.toMatch(/\u2014/);
  });

  it('every preset gives an editable draft, and none loosens Strict', () => {
    const styles = STYLE_SPECS.map((s) => ({ id: `id-${s.slug}`, slug: s.slug }));
    for (const p of ROOM_PRESETS) {
      const next = applyRoomPreset({ preservation: 'strict' }, p.room_type, styles);
      expect(next).toMatchObject({
        room_type: p.room_type,
        colour_mood: p.colour_mood,
        furnishing: p.furnishing,
        preservation: 'strict',
        style_id: `id-${p.default_styles[0]}`,
      });
    }
  });

  it('only a pooja room has protected items to keep', () => {
    expect(protectedKeepItems('pooja')).toEqual(['the mandir', 'the idols', 'sacred symbols']);
    expect(protectedKeepItems('living')).toEqual([]);
    expect(protectedKeepItems(undefined)).toEqual([]);
  });

  it('measures how much of a found part a selection covers', () => {
    // The left half of a 4 by 2 grid.
    const grid = encodeHitGrid([1, 1, 0, 0, 1, 1, 0, 0], 4, 2);
    const box = (x: number, w: number) =>
      ({ kind: 'box', mode: 'paint', x, y: 0, w, h: 1 }) as const;
    expect(gridCovered(box(0, 0.5), grid, 2)).toBe(1);
    expect(gridCovered(box(0, 0.25), grid, 2)).toBe(0.5);
    expect(gridCovered(box(0.5, 0.5), grid, 2)).toBe(0);
  });
});
