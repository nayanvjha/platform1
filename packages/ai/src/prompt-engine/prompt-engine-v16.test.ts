import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  WorkspacePhotoFlow,
  type GenerationSpec,
  type ReferenceAnalysis,
  type ReferenceRole,
  type SpecReference,
} from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { FAKE_FEATURES, FAKE_ROOM_V3 } from '../fake';
import {
  DEFAULT_FRAGMENTS_V15,
  DEFAULT_FRAGMENTS_V16,
  FRAGMENT_KEYS_V15,
  FRAGMENT_KEYS_V16,
  INSTRUCTION_MAX,
  compile,
  fragmentsV16FromSchema,
  specFromControlsV3,
} from './index';

/**
 * Compiler v16: the member's own words first. Every fixture here is synthetic (made up for the
 * test); none comes from a real member.
 */

const base = (over: Partial<GenerationSpec> = {}): GenerationSpec => ({
  spec_version: 1,
  room_type: 'auto',
  style_id: null,
  preservation: 'strict',
  prompt_text: '',
  lighting: { time_of_day: 'auto', fixtures: 'auto' },
  colour_mood: 'auto',
  furnishing: 'auto',
  plants: 'auto',
  accessories: 'auto',
  materials: { floor: null, walls: null },
  camera: { mode: 'auto' },
  references: [],
  concepts: 3,
  directions: [],
  seed: null,
  nonce: 'n'.repeat(32),
  ...over,
});

const analysis = (over: Partial<ReferenceAnalysis> = {}): ReferenceAnalysis => ({
  palette: ['#c8a27a', '#8b5a2b', '#efe6d8'],
  materials: ['teak', 'cane'],
  furniture: ['sofa', 'coffee-table'],
  lighting: ['warm-lamps'],
  style_words: ['warm', 'natural'],
  style_match: 'japandi',
  composition: { view: 'corner', height: 'high' },
  mood: ['cosy'],
  contains_people: false,
  contains_text: false,
  contains_logo_or_brand: false,
  refusal: null,
  notes: [],
  flags: { injection_suspected: false },
  ...over,
});

let n = 0;
const ref = (role: ReferenceRole, over: Partial<SpecReference> = {}): SpecReference => {
  n += 1;
  return {
    reference_id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    file_id: `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`,
    role,
    analysis: analysis(),
    as_image: true,
    ...over,
  };
};

const run = (version: 15 | 16, s: GenerationSpec, over: Record<string, unknown> = {}) =>
  compile(
    { ...s, directions: specFromControlsV3(s, null, { reading: FAKE_ROOM_V3 }) },
    FAKE_FEATURES,
    {
      compilerVersion: version,
      fragments: version === 16 ? DEFAULT_FRAGMENTS_V16 : DEFAULT_FRAGMENTS_V15,
      concept: 1,
      roomFacts: FAKE_ROOM_V3,
      provider: 'gemini',
      input: { width: 1536, height: 2048 },
      ...over,
    },
  );

const section = (c: { sections: { id: string; text: string }[] }, id: string) =>
  c.sections.find((s) => s.id === id)?.text ?? '';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** A synthetic kitchen restyle: a long style, strict preservation and a keep list. */
const KITCHEN_WORDS =
  'Calm modern kitchen with warm oak cabinets, completely clear counters with nothing on them, soft neutral tones and simple finishes';
const kitchen = (over: Partial<GenerationSpec> = {}) =>
  base({
    room_type: 'kitchen_modular',
    style_slug: 'japandi',
    preservation: 'strict',
    prompt_text: KITCHEN_WORDS,
    ...over,
  });
const KITCHEN_OPTS = { keepList: ['layout'] };

const WORDS = 'Warm, calm and earthy with cane and linen. '.repeat(30);
const LOCKS = Array.from({ length: 8 }, (_, i) =>
  `the carved wooden thing number ${i} here`.padEnd(40, 'x').slice(0, 40),
);
const KEEP = ['wall colour', 'floor', 'the study table', 'the mirror'];
/** The sections v16 never drops or shortens: they must equal v15's whenever v15 sends them. */
const NEVER_CUT = [
  'system_rules',
  'preservation',
  'locks',
  'room_state',
  'base_kind',
  'photo_tool',
  'photo_flow',
  'provider_format',
] as const;
const QUOTED = /^The person asks: "(.+)"$/;

describe('compiler v16: the member words come back whole', () => {
  it('a long kitchen restyle keeps the whole sentence where v15 left a lone quote', () => {
    const said = `The person asks: "${KITCHEN_WORDS}"`;
    const a = run(15, kitchen(), KITCHEN_OPTS);
    expect(a.warnings).toContain('trimmed');
    expect(section(a, 'user_instruction').length).toBeLessThan(said.length);
    const b = run(16, kitchen(), KITCHEN_OPTS);
    expect(b.compiler_version).toBe(16);
    expect(section(b, 'user_instruction')).toBe(said);
    expect(b.instruction).toContain('completely clear counters with nothing on them');
    expect(b.instruction.length).toBeLessThanOrEqual(INSTRUCTION_MAX);
    expect(b.warnings).toContain('trimmed');
    for (const id of NEVER_CUT) expect(section(b, id), id).toBe(section(a, id));
  });

  it('with locks, a chat keep list and long words it still keeps the whole sentence', () => {
    const s = kitchen({
      prompt_text: `${KITCHEN_WORDS}. ${'Soft light, oak and linen. '.repeat(8)}`,
    });
    const o = { keepList: ['layout', 'the window', 'the sink'], locks: LOCKS.slice(0, 3) };
    const a = run(15, s, o);
    const b = run(16, s, o);
    expect(section(a, 'user_instruction').length).toBeLessThan(
      section(b, 'user_instruction').length,
    );
    expect(section(b, 'user_instruction')).toContain('Soft light, oak and linen.');
    expect(b.instruction.length).toBeLessThanOrEqual(INSTRUCTION_MAX);
    for (const id of NEVER_CUT) expect(section(b, id), id).toBe(section(a, id));
  });

  it('when the whole sentence does not fit, the room facts and negative list give way first', () => {
    const words = `${KITCHEN_WORDS}. ${'Soft light on oak, linen blinds and a clear stone top. '.repeat(9)}`;
    const s = kitchen({ prompt_text: words });
    const a = run(15, s, KITCHEN_OPTS);
    const b = run(16, s, KITCHEN_OPTS);
    const full = `The person asks: "${words.trim()}"`;
    // The precondition: v15's own room facts and negative list leave no room for the sentence.
    expect(section(a, 'room_facts')).not.toBe('');
    expect(section(a, 'negative')).not.toBe('');
    expect(
      a.instruction.length - section(a, 'user_instruction').length + full.length,
    ).toBeGreaterThan(INSTRUCTION_MAX);
    expect(section(b, 'user_instruction')).toBe(full);
    expect(section(b, 'room_facts')).toBe('');
    expect(b.instruction.length).toBeLessThanOrEqual(INSTRUCTION_MAX);
    expect(b.warnings).toContain('trimmed');
    for (const id of NEVER_CUT) expect(section(b, id), id).toBe(section(a, id));
  });
});

describe('compiler v16: otherwise exactly v15', () => {
  it('same instruction (by hash), sections and image roles whenever v15 sends the words whole', () => {
    const refs = [ref('style'), ref('furniture'), ref('material', { as_image: false })];
    let same = 0;
    for (const mode of ['strict', 'flexible', 'conceptual'] as const)
      for (const s of [
        base({ preservation: mode }),
        base({ preservation: mode, prompt_text: 'A warm, bright reading corner.' }),
        base({ preservation: mode, references: refs, room_state: 'old', prompt_text: 'Cane.' }),
        base({ preservation: mode, references: refs, photo_tool: 'furnish_with_items' }),
        base({ preservation: mode, photo_flow: 'room_renovation', prompt_text: 'Warm oak.' }),
        base({ preservation: mode, photo_flow: 'exterior_redesign', prompt_text: WORDS }),
      ]) {
        const a = run(15, s, { keepList: ['wall colour'] });
        const b = run(16, s, { keepList: ['wall colour'] });
        const words = s.prompt_text
          ? `The person asks: "${s.prompt_text.trim().slice(0, 1000)}"`
          : '';
        if (section(a, 'user_instruction') !== words) {
          // v15 cut the words: v16 sends them whole instead.
          expect(section(b, 'user_instruction'), mode).toBe(words);
          continue;
        }
        same += 1;
        expect(sha(b.instruction), mode).toBe(sha(a.instruction));
        expect(b.sections).toEqual(a.sections);
        expect(b.warnings).toEqual(a.warnings);
        expect(b.instruction_hash).toBe(a.instruction_hash);
        expect(b.imageRoles).toEqual(a.imageRoles);
      }
    expect(same).toBeGreaterThanOrEqual(10);
  }, 60_000);

  it('strict with no reading words: even a short sentence v15 cut to a lone quote comes back', () => {
    const s = base({ prompt_text: 'A warm, bright reading corner.' });
    const a = run(15, s, { keepList: ['wall colour'] });
    expect(section(a, 'user_instruction')).toBe('"');
    const b = run(16, s, { keepList: ['wall colour'] });
    expect(section(b, 'user_instruction')).toBe(
      'The person asks: "A warm, bright reading corner."',
    );
    expect(b.instruction.length).toBeLessThanOrEqual(INSTRUCTION_MAX);
    for (const id of NEVER_CUT) expect(section(b, id), id).toBe(section(a, id));
  });

  it('a first pass is v15 byte for byte, even with long words', () => {
    for (const flow of ['room_renovation', 'old_home_renewal'] as const) {
      const s = kitchen({ photo_flow: flow, photo_pass: 'clear', prompt_text: WORDS });
      const a = run(15, s, { keepList: KEEP, locks: LOCKS });
      const b = run(16, s, { keepList: KEEP, locks: LOCKS });
      expect(b.instruction).toBe(a.instruction);
      expect(b.sections).toEqual(a.sections);
      expect(b.warnings).toEqual(a.warnings);
    }
  });
});

describe('compiler v16: length', () => {
  it('the largest inputs fit the limit, never leave a lone quote and never cut the kept sections', () => {
    const refs = [ref('style'), ref('furniture'), ref('material')];
    const shapes: Partial<GenerationSpec>[] = [
      {},
      { photo_tool: 'soft_furnishing', base_kind: 'white_model', references: refs },
      ...WorkspacePhotoFlow.options.map((flow) => ({
        photo_flow: flow,
        photo_tool: 'soft_furnishing' as const,
        base_kind: 'white_model' as const,
        references: refs,
      })),
    ];
    for (const mode of ['strict', 'flexible', 'conceptual'] as const)
      for (const style_slug of [undefined, 'japandi'])
        for (const shape of shapes) {
          const s = base({
            preservation: mode,
            room_type: 'kitchen_modular',
            prompt_text: WORDS,
            room_state: 'old',
            ...(style_slug ? { style_slug } : {}),
            ...shape,
          });
          const o = { keepList: KEEP, locks: LOCKS };
          const a = run(15, s, o);
          const c = run(16, s, o);
          const label = `${mode} ${style_slug} ${JSON.stringify(shape.photo_flow)}`;
          expect(c.instruction.length, label).toBeLessThanOrEqual(INSTRUCTION_MAX);
          const said = section(c, 'user_instruction');
          // Never a lone or empty quote: whole words in a closed quote, or (when the kept sections
          // alone leave no room for a single word) no quote at all.
          expect(said, label).not.toBe('"');
          if (said) expect(said, label).toMatch(QUOTED);
          const kept = (x: string) => (x ? (QUOTED.exec(x)?.[1] ?? '') : '');
          expect(kept(said).length, label).toBeGreaterThanOrEqual(
            kept(section(a, 'user_instruction')).length,
          );
          const full = `The person asks: "${WORDS.trim().slice(0, 1000)}"`;
          if (said !== full) {
            // Cut only after everything that may give way has: and the whole sentence cannot fit.
            for (const id of ['room_facts', 'room_logic', 'preferences', 'negative'])
              expect(section(c, id), `${label} ${id}`).toBe('');
            expect(c.instruction.length - said.length + full.length, label).toBeGreaterThan(
              INSTRUCTION_MAX,
            );
          }
          for (const id of NEVER_CUT) expect(section(c, id), `${label} ${id}`).toBe(section(a, id));
        }
  }, 60_000);
});

describe('the c16 words', () => {
  it('are exactly the c15 keys and text', () => {
    expect(FRAGMENT_KEYS_V16).toEqual(FRAGMENT_KEYS_V15);
    expect(DEFAULT_FRAGMENTS_V16).toEqual(DEFAULT_FRAGMENTS_V15);
    const c16 = {
      kind: 'compiler_fragments',
      compiler_version: 16,
      fragments: DEFAULT_FRAGMENTS_V16,
    };
    expect(fragmentsV16FromSchema(c16)).toEqual(DEFAULT_FRAGMENTS_V16);
    const { 'flow.room_renovation': _gone, ...c14ish } = DEFAULT_FRAGMENTS_V16;
    expect(fragmentsV16FromSchema({ kind: 'compiler_fragments', fragments: c14ish })).toBeNull();
  });
});

describe('seed 376: the inactive c16 row', () => {
  const sql = readFileSync(
    join(__dirname, '..', '..', '..', 'db', 'seeds', '376_room_redesign_c16.sql'),
    'utf8',
  );
  it('equals the c15 map, is inserted inactive and touches no other prompt', () => {
    const m = /'room_redesign', 'c16', 'CTO', '(?:[^']|'')*', '',\s*'(\{[\s\S]*?\})', false\)/.exec(
      sql,
    );
    expect(m).not.toBeNull();
    const schema = JSON.parse(m![1]!.replace(/''/g, "'")) as { compiler_version: number };
    expect(schema.compiler_version).toBe(16);
    expect(fragmentsV16FromSchema(schema)).toEqual(DEFAULT_FRAGMENTS_V15);
    expect(sql).toContain('ON CONFLICT (capability, version) DO NOTHING;');
    expect(sql).not.toMatch(/active\s*=\s*true|UPDATE ai_prompts|\btrue\)|INSERT INTO settings/);
    expect(sql).not.toMatch(/\u2014/);
  });
});
