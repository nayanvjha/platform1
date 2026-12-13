import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  REDESIGN_RULES,
  WorkspacePhotoFlow,
  WorkspaceRedesignTool,
  type GenerationSpec,
  type ReferenceAnalysis,
  type ReferenceRole,
  type SpecReference,
} from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { FAKE_FEATURES, FAKE_ROOM_V3 } from '../fake';
import { MEASUREMENT_RE, MONEY_RE } from '../hooks';
import {
  DEFAULT_FRAGMENTS_V14,
  DEFAULT_FRAGMENTS_V15,
  FRAGMENT_KEYS_V14,
  FRAGMENT_KEYS_V15,
  INSTRUCTION_MAX,
  PHOTO_FLOW_KEYS_V15,
  compile,
  fragmentsV15FromSchema,
  specFromControlsV3,
} from './index';

/** AHS-P06.6, compiler v15: the guided photo flows on top of v14. */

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

const run = (version: 14 | 15, s: GenerationSpec, over: Record<string, unknown> = {}) =>
  compile(
    { ...s, directions: specFromControlsV3(s, null, { reading: FAKE_ROOM_V3 }) },
    FAKE_FEATURES,
    {
      compilerVersion: version,
      fragments: version === 15 ? DEFAULT_FRAGMENTS_V15 : DEFAULT_FRAGMENTS_V14,
      concept: 1,
      roomFacts: FAKE_ROOM_V3,
      provider: 'gemini',
      input: { width: 1536, height: 2048 },
      ...over,
    },
  );
const WORDS = 'Warm, calm and earthy with cane and linen. '.repeat(30);
const LOCKS = Array.from({ length: 8 }, (_, i) =>
  `the carved wooden thing number ${i} here`.padEnd(40, 'x').slice(0, 40),
);
const F = DEFAULT_FRAGMENTS_V15;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

describe('compiler v15: no flow is exactly v14', () => {
  it('same instruction (by hash), sections and image roles, with and without a c14 tool', () => {
    const refs = [ref('style'), ref('furniture'), ref('material', { as_image: false })];
    for (const mode of ['strict', 'flexible', 'conceptual'] as const)
      for (const over of [{}, { keepList: ['wall colour'] }, { locks: ['sofa', 'walls'] }])
        for (const s of [
          base({ preservation: mode }),
          base({ preservation: mode, references: refs, room_state: 'old' }),
          base({ preservation: mode, references: refs, photo_tool: 'furnish_with_items' }),
          base({ preservation: mode, prompt_text: WORDS, base_kind: 'sketch' }),
        ]) {
          const a = run(14, s, over);
          const b = run(15, s, over);
          expect(sha(b.instruction), mode).toBe(sha(a.instruction));
          expect(b.sections).toEqual(a.sections);
          expect(b.instruction_hash).toBe(a.instruction_hash);
          expect(b.imageRoles).toEqual(a.imageRoles);
          expect(b.compiler_version).toBe(15);
        }
  }, 60_000);

  it('older compilers ignore a flow and a pass', () => {
    const a = run(14, base({ photo_flow: 'exterior_redesign', photo_pass: 'clear' }));
    expect(a.instruction).toBe(run(14, base()).instruction);
  });
});

describe('two-pass flows', () => {
  it('the design pass adds the flow sentence after the preservation group, room state first', () => {
    for (const flow of ['room_renovation', 'old_home_renewal'] as const) {
      const c = run(15, base({ photo_flow: flow, room_state: 'bare_shell', prompt_text: 'teak' }), {
        roomFacts: null,
      });
      const ids = c.sections.filter((x) => x.text).map((x) => x.id);
      // After the preservation group: the room state when it fits, else it gave way (recorded).
      const before = ids[ids.indexOf('photo_flow') - 1];
      expect(['preservation', 'locks', 'room_state']).toContain(before);
      if (!ids.includes('room_state')) expect(c.warnings).toContain('trimmed');
      expect(c.instruction).toContain(F[`flow.${flow}`]);
      expect(c.instruction).toContain('teak');
      expect(c.instruction).not.toContain(F[`pass.clear.${flow}`]);
    }
  });

  it('the first pass asks only to empty or clean up: no style, words, references or state', () => {
    const refs = [ref('style'), ref('furniture')];
    for (const flow of ['room_renovation', 'old_home_renewal'] as const) {
      const s = base({
        photo_flow: flow,
        photo_pass: 'clear',
        room_state: 'old',
        prompt_text: 'make it teak and cane',
        references: refs,
        style_slug: 'japandi',
        photo_tool: 'furnish_with_items',
      });
      const c = run(15, s, { keepList: ['the mirror'] });
      const ids = c.sections.filter((x) => x.text).map((x) => x.id);
      expect(ids).toEqual(['system_rules', 'photo_flow', 'negative', 'provider_format']);
      // Nothing that keeps the furniture or asks to restyle is left to disagree with "empty it".
      expect(c.instruction).not.toMatch(/every main piece of furniture|restyle/i);
      expect(c.instruction).toContain(F[`pass.clear.${flow}`]);
      expect(c.instruction).not.toMatch(/teak|cane|inspiration|Style:/);
      expect(c.instruction).not.toContain(F['room_state.old']);
      expect(c.instruction).not.toContain(F[`flow.${flow}`]);
    }
  });
});

describe('the front of a house', () => {
  it('replaces every room sentence with the house-front words and keeps the member words', () => {
    const s = base({
      photo_flow: 'exterior_redesign',
      room_state: 'old',
      prompt_text: 'terracotta and white',
      references: [ref('style')],
    });
    const c = run(15, s);
    expect(c.instruction.startsWith(F['exterior.rules'])).toBe(true);
    expect(c.instruction).toContain(F['exterior.preservation']);
    expect(c.instruction).toContain(F['exterior.state.old']);
    expect(c.instruction).toContain(F['exterior.references']);
    expect(c.instruction).toContain(F['exterior.negative']);
    expect(c.instruction).toContain(F['exterior.format']);
    expect(c.instruction).toContain('terracotta and white');
    // No room words left over to disagree with the house front.
    expect(c.instruction).not.toContain(REDESIGN_RULES);
    expect(c.instruction).not.toContain(F['rules.core']);
    expect(c.instruction).not.toContain(F['format.gemini']);
    expect(c.instruction).not.toMatch(/Furniture:|interior photograph|room photo/);
    const ids = c.sections.filter((x) => x.text).map((x) => x.id);
    expect(ids).not.toContain('room_facts');
    expect(ids).not.toContain('room_logic');
    expect(ids).not.toContain('preferences');
  });

  it('"furnished" has no building sentence, and a c14 tool or base kind is ignored', () => {
    const plain = run(15, base({ photo_flow: 'exterior_redesign' }));
    const furnished = run(15, base({ photo_flow: 'exterior_redesign', room_state: 'furnished' }));
    expect(furnished.instruction).toBe(plain.instruction);
    for (const tool of WorkspaceRedesignTool.options) {
      const c = run(
        15,
        base({ photo_flow: 'exterior_redesign', photo_tool: tool, base_kind: 'sketch' }),
      );
      expect(c.instruction).toBe(plain.instruction);
    }
  });
});

describe('length', () => {
  it('every flow fits the instruction limit at the largest inputs, and says so when it gives way', () => {
    const refs = [ref('style'), ref('furniture'), ref('material')];
    for (const mode of ['strict', 'flexible', 'conceptual'] as const)
      for (const flow of WorkspacePhotoFlow.options)
        for (const pass of [undefined, 'clear'] as const) {
          const c = run(
            15,
            base({
              preservation: mode,
              prompt_text: WORDS,
              room_state: 'old',
              photo_flow: flow,
              ...(pass ? { photo_pass: pass } : {}),
              photo_tool: 'soft_furnishing',
              base_kind: 'white_model',
              references: refs,
            }),
            { keepList: ['wall colour', 'floor', 'the study table', 'the mirror'], locks: LOCKS },
          );
          expect(c.instruction.length, `${mode} ${flow} ${pass}`).toBeLessThanOrEqual(
            INSTRUCTION_MAX,
          );
          if (flow !== 'exterior_redesign' && !pass && !c.instruction.includes(F[`flow.${flow}`]))
            expect(c.warnings).toContain('trimmed');
        }
  }, 60_000);
});

describe('the c15 words', () => {
  it('keys are every c14 key plus the flow keys; no size, price, em dash or bare AI', () => {
    expect(FRAGMENT_KEYS_V15).toEqual([...FRAGMENT_KEYS_V14, ...PHOTO_FLOW_KEYS_V15]);
    for (const k of PHOTO_FLOW_KEYS_V15) {
      const t = F[k];
      expect(t.length, k).toBeGreaterThan(0);
      expect(MEASUREMENT_RE.test(t), k).toBe(false);
      expect(MONEY_RE.test(t), k).toBe(false);
      expect(t).not.toMatch(/—|\bAI\b/);
    }
  });
});

describe('seed 167: the inactive c15 row', () => {
  const sql = readFileSync(
    join(__dirname, '..', '..', '..', 'db', 'seeds', '167_ahs_photo_flows.sql'),
    'utf8',
  );
  it('equals the c15 map, is inserted inactive and touches no other prompt', () => {
    const m = /'room_redesign', 'c15', 'CTO', '(?:[^']|'')*', '',\s*'(\{[\s\S]*?\})', false\)/.exec(
      sql,
    );
    expect(m).not.toBeNull();
    expect(fragmentsV15FromSchema(JSON.parse(m![1]!.replace(/''/g, "'")))).toEqual(
      DEFAULT_FRAGMENTS_V15,
    );
    expect(sql).toContain('ON CONFLICT (capability, version) DO NOTHING;');
    expect(sql).not.toMatch(/active\s*=\s*true|UPDATE ai_prompts|\btrue\)|INSERT INTO settings/);
    expect(sql).not.toMatch(/—/);
  });
});
