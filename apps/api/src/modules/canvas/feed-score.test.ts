import { describe, expect, it } from 'vitest';
import {
  FEED_WEIGHTS,
  hasPicks,
  interleave,
  isNegative,
  PICK_ABOVE,
  scoreTile,
  whyReasons,
  type TasteSignals,
  type TileFacts,
} from './feed-score';

const signals: TasteSignals = {
  rooms: ['living'],
  styles: ['japandi'],
  city: 'pune',
  negativeRooms: [],
  negativeStyles: [],
};
const tile = (over: Partial<TileFacts> = {}): TileFacts => ({
  room: null,
  styles: [],
  inCity: false,
  followed: false,
  ...over,
});

describe('PT-02 feed score', () => {
  it('uses the FR-1 weights: room 3, style 2, follow 2, city 1, negative -5', () => {
    expect(FEED_WEIGHTS).toEqual({ room: 3, style: 2, follow: 2, city: 1, negative: -5 });
    expect(scoreTile(tile({ room: 'living' }), signals)).toBe(3);
    expect(scoreTile(tile({ styles: ['japandi', 'minimal'] }), signals)).toBe(2);
    expect(scoreTile(tile({ inCity: true }), signals)).toBe(1);
    expect(scoreTile(tile({ followed: true }), signals)).toBe(2);
    expect(scoreTile(tile({ room: 'living', styles: ['japandi'], inCity: true }), signals)).toBe(6);
    expect(scoreTile(tile({ room: 'kitchen', styles: ['minimal'] }), signals)).toBe(0);
  });

  it('a city earns nothing when the member set none', () => {
    expect(scoreTile(tile({ inCity: true }), { ...signals, city: null })).toBe(0);
  });

  it('a See fewer beats a pick for the same key, and penalises the tile', () => {
    const s = { ...signals, negativeStyles: ['japandi'] };
    expect(isNegative(tile({ styles: ['japandi'] }), s)).toBe(true);
    expect(scoreTile(tile({ room: 'living', styles: ['japandi'] }), s)).toBe(3 - 5);
    expect(hasPicks(s)).toBe(true);
    expect(hasPicks({ ...s, rooms: [], negativeStyles: ['japandi'] })).toBe(false);
    expect(isNegative(tile({ room: 'kitchen' }), { ...signals, negativeRooms: ['kitchen'] })).toBe(
      true,
    );
  });

  it('no picks means no personalisation (FR-8)', () => {
    expect(hasPicks({ ...signals, rooms: [], styles: [] })).toBe(false);
  });

  it('is deterministic for the same input', () => {
    const t = tile({ room: 'living', styles: ['japandi'] });
    expect(new Set(Array.from({ length: 20 }, () => scoreTile(t, signals))).size).toBe(1);
  });

  it('explains with at most two reasons, strongest first, or Something different (FR-3)', () => {
    expect(
      whyReasons(tile({ room: 'living', styles: ['japandi'], inCity: true }), signals),
    ).toEqual([
      { code: 'style', value: 'japandi' },
      { code: 'room', value: 'living' },
    ]);
    // The city alone is not a pick: the feed lays such a tile out as a different one.
    expect(whyReasons(tile({ inCity: true }), signals)).toEqual([
      { code: 'different', value: null },
      { code: 'city', value: 'pune' },
    ]);
    expect(scoreTile(tile({ inCity: true }), signals)).toBeLessThanOrEqual(PICK_ABOVE);
    for (const t of [{ room: 'living' }, { styles: ['japandi'] }, { followed: true }])
      expect(scoreTile(tile(t), signals)).toBeGreaterThan(PICK_ABOVE);
    expect(whyReasons(tile({ room: 'kitchen' }), signals)).toEqual([
      { code: 'different', value: null },
    ]);
  });

  it('puts a different tile in every 5th slot and fills from either stream when one runs dry (FR-2)', () => {
    const m = Array.from({ length: 30 }, (_, i) => `m${i}`);
    const o = Array.from({ length: 30 }, (_, i) => `o${i}`);
    const { page, usedMatched, usedOther } = interleave(m, o, 20);
    expect(page).toHaveLength(20);
    expect(page.filter((_, i) => (i + 1) % 5 === 0)).toEqual(['o0', 'o1', 'o2', 'o3']);
    expect(page.filter((x) => x.startsWith('m'))).toHaveLength(16);
    expect([usedMatched, usedOther]).toEqual([16, 4]);

    const dryM = interleave(['m0', 'm1'], o, 6);
    expect(dryM.page).toEqual(['m0', 'm1', 'o0', 'o1', 'o2', 'o3']);
    const dryO = interleave(m, [], 6);
    expect(dryO.page).toEqual(['m0', 'm1', 'm2', 'm3', 'm4', 'm5']);
    // Disjoint streams never repeat a tile.
    expect(new Set(page).size).toBe(page.length);
  });
});
