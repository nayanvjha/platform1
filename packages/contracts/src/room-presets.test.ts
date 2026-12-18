import { describe, expect, it } from 'vitest';
import { CatalogueCategory } from './catalogue';
import {
  AiStylesTestedSetting,
  PresetRoomType,
  ROOM_PRESET_BY_TYPE,
  ROOM_PRESETS,
  RoomPreset,
} from './room-presets';
import { STYLE_SPECS } from './style-specs';

/** AI-03 (FR-3, FR-4, FR-10): one preset per room, every value real, pooja's sacred items kept. */
describe('AI-03 room presets', () => {
  it('has exactly one valid preset for each of the 13 rooms', () => {
    expect(ROOM_PRESETS).toHaveLength(13);
    expect(new Set(ROOM_PRESETS.map((p) => p.room_type))).toEqual(new Set(PresetRoomType.options));
    for (const p of ROOM_PRESETS) expect(RoomPreset.parse(p)).toEqual(p);
  });

  it('every default style exists and the first one suits the room', () => {
    const specs = new Map(STYLE_SPECS.map((s) => [s.slug, s]));
    for (const p of ROOM_PRESETS) {
      for (const slug of p.default_styles) expect(specs.has(slug)).toBe(true);
      expect(new Set(p.default_styles).size).toBe(3);
      expect(specs.get(p.default_styles[0]!)!.best_room_types).toContain(p.room_type);
    }
  });

  it('every typical item is a catalogue category', () => {
    for (const p of ROOM_PRESETS)
      for (const c of p.typical_items) expect(CatalogueCategory.options).toContain(c);
  });

  it('pooja protects the mandir, idols and sacred symbols, and starts Strict with Vastu on', () => {
    const pooja = ROOM_PRESET_BY_TYPE.get('pooja')!;
    expect(pooja.protected).toEqual(['mandir', 'idols', 'sacred_symbols']);
    expect(pooja.preservation).toBe('strict');
    expect(pooja.vastu_default).toBe(true);
    // No other room claims a sacred item.
    for (const p of ROOM_PRESETS.filter((x) => x.room_type !== 'pooja'))
      expect(p.protected).toEqual([]);
  });

  it('Vastu starts on for pooja, the modular kitchen, the master bedroom and the living room only', () => {
    expect(
      ROOM_PRESETS.filter((p) => p.vastu_default)
        .map((p) => p.room_type)
        .sort(),
    ).toEqual(['bedroom_master', 'kitchen_modular', 'living', 'pooja']);
  });

  it('the tested-styles setting takes known slugs and a date only', () => {
    expect(
      AiStylesTestedSetting.safeParse({ slugs: ['japandi'], tested_at: '2026-12-18' }).success,
    ).toBe(true);
    expect(
      AiStylesTestedSetting.safeParse({ slugs: ['boho'], tested_at: '2026-12-18' }).success,
    ).toBe(false);
  });
});
