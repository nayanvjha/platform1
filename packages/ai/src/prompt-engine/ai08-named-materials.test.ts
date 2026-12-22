import { STYLE_SPECS, styleSpec, type GenerationSpec } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import {
  candidateStyles,
  colourWord,
  resolveAutoStylesV2,
  specFromControlsV3,
  wordColours,
  wordMaterials,
  wordPalette,
} from './index';

// AI-08 follow-up (gen 7, staging run 4c838ac9): the card said "warm oak cabinets", Auto chose
// Minimal (microcement, matte lacquer, grey), and the code-made direction beat the person's words.
// TEST FIXTURES: the words are the run's stored direction; the key is made up.
const GEN7 =
  'Calm modern kitchen with warm oak cabinets, completely clear counters with nothing on them, soft neutral tones and simple finishes';
const KEY = '00000000-0000-4000-8000-00000000f330';

const base = (over: Partial<GenerationSpec> = {}): GenerationSpec => ({
  spec_version: 1,
  room_type: 'kitchen_modular',
  style_id: null,
  preservation: 'strict',
  prompt_text: GEN7,
  lighting: { time_of_day: 'auto', fixtures: 'auto' },
  colour_mood: 'auto',
  furnishing: 'auto',
  plants: 'auto',
  accessories: 'auto',
  materials: { floor: null, walls: null },
  camera: { mode: 'auto' },
  references: [],
  concepts: 1,
  directions: [],
  seed: null,
  nonce: 'n'.repeat(32),
  ...over,
});
const usesOak = (slug: string | null) =>
  !!slug && styleSpec(slug)!.materials.some((m) => m.split('-').includes('oak'));

describe('AI-08 follow-up: materials the person names beat the auto style', () => {
  it('reads "warm oak" from the words, with its tone', () => {
    expect(wordMaterials(GEN7)).toEqual(['warm-oak']);
    expect(wordMaterials('brass handles and a teak table')).toEqual(['brass', 'teak']);
    expect(wordMaterials('make it warmer, less clutter')).toEqual([]);
  });

  it.each(['v2', 'v3'] as const)(
    'gen 7 (%s table): Auto picks an oak style and the direction leads with warm oak',
    (table) => {
      const o = { autoStyles: { key: KEY, table } };
      const [style] = candidateStyles(base(), 1, o);
      expect(usesOak(style!.slug)).toBe(true);
      const [d] = specFromControlsV3(base(), null, o);
      expect(d!.materials[0]).toBe('warm-oak');
      expect(d!.materials).not.toContain('matte-lacquer');
      expect(d!.materials).not.toContain('microcement');
    },
  );

  it('words that name no material leave Auto exactly as before', () => {
    const o = { autoStyles: { key: KEY, table: 'v3' as const } };
    const plain = base({ prompt_text: 'calm and simple, clear counters' });
    expect(candidateStyles(plain, 3, o).map((x) => x.slug)).toEqual(
      resolveAutoStylesV2(null, plain.preferences, plain.room_type, 3, {
        key: KEY,
        table: 'v3',
      }),
    );
    expect(specFromControlsV3(plain, null, o)[0]!.materials).toEqual(
      styleSpec(specFromControlsV3(plain, null, o)[0]!.style_slug)!.materials.slice(0, 6),
    );
  });

  it('a style the person names still wins, and "More like this" avoids what was shown', () => {
    expect(
      candidateStyles(base({ prompt_text: `Japandi, ${GEN7}` }), 1, {}).map((x) => x.slug),
    ).toEqual(['japandi']);
    const shown = ['japandi', 'scandinavian', 'contemporary-classic'];
    const [next] = candidateStyles(base(), 1, { autoStyles: { key: KEY, avoid: shown } });
    expect(shown).not.toContain(next!.slug);
  });
});

describe('AI-08 follow-up: colours the person names lead the palette', () => {
  const base_ = (h: string) => colourWord(h).replace(/^(pale|deep) /, '');

  it('gen 7: "soft neutral tones" puts a neutral first in the direction', () => {
    const [d] = specFromControlsV3(base(), null, { autoStyles: { key: KEY, table: 'v3' } });
    expect(['white', 'beige', 'grey']).toContain(base_(d!.palette[0]!));
  });

  it('a code-made direction leads with the colour the words ask for, not the style default', () => {
    const words = 'Warm oak cabinets and sage green walls';
    const o = { autoStyles: { key: KEY, table: 'v3' as const } };
    const [d] = specFromControlsV3(base({ prompt_text: words }), null, o);
    expect(base_(styleSpec(d!.style_slug)!.palette[0]!)).not.toMatch(/green|olive/);
    expect(base_(d!.palette[0]!)).toMatch(/green|olive/);
  });

  it('a colour the style lacks comes from the library, never a new value', () => {
    const minimal = styleSpec('minimal')!.palette;
    const out = wordPalette('a navy blue sofa', minimal);
    expect(base_(out[0]!)).toBe('blue');
    expect(minimal).not.toContain(out[0]);
    expect(STYLE_SPECS.some((st) => st.palette.includes(out[0]!))).toBe(true);
    expect(out.slice(1).every((h) => minimal.includes(h))).toBe(true);
    expect(out.length).toBeLessThanOrEqual(6);
  });

  it("no colour words: the palette is the style's own", () => {
    const minimal = styleSpec('minimal')!.palette;
    expect(wordColours('warm oak cabinets, clear counters')).toEqual([]);
    expect(wordPalette('warm oak cabinets, clear counters', minimal)).toEqual(minimal.slice(0, 6));
  });
});
