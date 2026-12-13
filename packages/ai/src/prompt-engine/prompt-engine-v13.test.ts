import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WorkspaceRoomState, type GenerationSpec } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { FAKE_FEATURES, FAKE_ROOM_V3 } from '../fake';
import { MEASUREMENT_RE, MONEY_RE } from '../hooks';
import {
  DEFAULT_FRAGMENTS_V12,
  DEFAULT_FRAGMENTS_V13,
  FRAGMENT_KEYS_V12,
  FRAGMENT_KEYS_V13,
  INSTRUCTION_MAX,
  ROOM_STATE_KEYS,
  compile,
  fragmentsV13FromSchema,
  specFromControlsV3,
} from './index';

/** AHS-P06.1, compiler v13: the "What is this room now?" sentence on top of v12. */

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
const run = (version: 12 | 13, s: GenerationSpec, over: Record<string, unknown> = {}) =>
  compile(
    { ...s, directions: specFromControlsV3(s, null, { reading: FAKE_ROOM_V3 }) },
    FAKE_FEATURES,
    {
      compilerVersion: version,
      fragments: version === 13 ? DEFAULT_FRAGMENTS_V13 : DEFAULT_FRAGMENTS_V12,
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

describe('compiler v13: no room state is exactly v12', () => {
  it('same instruction, sections and hash in every mode, with and without words, keeps and locks', () => {
    for (const mode of ['strict', 'flexible', 'conceptual'] as const)
      for (const concept of [1, 2, 3])
        for (const over of [
          {},
          { keepList: ['wall colour', 'floor'] },
          { locks: ['sofa', 'walls'] },
        ])
          for (const words of ['', WORDS]) {
            const s = base({ preservation: mode, prompt_text: words });
            const a = run(12, s, { concept, ...over });
            const b = run(13, s, { concept, ...over });
            expect(b.instruction, `${mode} ${concept}`).toBe(a.instruction);
            expect(b.sections).toEqual(a.sections);
            expect(b.instruction_hash).toBe(a.instruction_hash);
            expect(b.compiler_version).toBe(13);
          }
  }, 60_000);

  it('older compilers ignore a room state', () => {
    const s = base({ room_state: 'bare_shell' });
    for (const v of [11, 12] as const) {
      const a = compile(s, FAKE_FEATURES, {
        compilerVersion: v,
        fragments: DEFAULT_FRAGMENTS_V13,
        concept: 1,
      });
      const b = compile(base(), FAKE_FEATURES, {
        compilerVersion: v,
        fragments: DEFAULT_FRAGMENTS_V13,
        concept: 1,
      });
      expect(a.instruction, `v${v}`).toBe(b.instruction);
    }
  });
});

describe('compiler v13: the room state sentence', () => {
  it('states the chosen state right after preservation (before any locks)', () => {
    for (const state of WorkspaceRoomState.options) {
      const c = run(13, base({ room_state: state }), { locks: ['sofa'] });
      const ids = c.sections.map((x) => x.id);
      expect(ids.indexOf('room_state'), state).toBe(ids.indexOf('preservation') + 1);
      expect(ids.indexOf('locks')).toBe(ids.indexOf('room_state') + 1);
      expect(c.sections.find((x) => x.id === 'room_state')?.text).toBe(
        DEFAULT_FRAGMENTS_V13[`room_state.${state}`],
      );
      expect(c.instruction).toContain(DEFAULT_FRAGMENTS_V13[`room_state.${state}`]);
    }
  });

  it('fits the instruction limit at the largest inputs, or leaves the sentence out and says so', () => {
    for (const mode of ['strict', 'flexible', 'conceptual'] as const)
      for (const state of WorkspaceRoomState.options) {
        const c = run(13, base({ preservation: mode, prompt_text: WORDS, room_state: state }), {
          keepList: ['wall colour', 'floor', 'the study table', 'the mirror'],
          locks: LOCKS,
        });
        expect(c.instruction.length, `${mode} ${state}`).toBeLessThanOrEqual(INSTRUCTION_MAX);
        const has = c.sections.some((x) => x.id === 'room_state');
        if (!has) expect(c.warnings).toContain('trimmed');
        for (const l of LOCKS) expect(c.instruction).toContain(`"${l}"`);
      }
  });

  it('every room state has a sentence that keeps the structure and states no size or price', () => {
    expect(ROOM_STATE_KEYS.map((k) => k.replace('room_state.', ''))).toEqual(
      WorkspaceRoomState.options,
    );
    for (const k of ROOM_STATE_KEYS) {
      const t = DEFAULT_FRAGMENTS_V13[k];
      expect(MEASUREMENT_RE.test(t), k).toBe(false);
      expect(MONEY_RE.test(t), k).toBe(false);
      expect(t).not.toMatch(/—|\bAI\b/);
    }
    for (const k of ['room_state.bare_shell', 'room_state.old'] as const)
      expect(DEFAULT_FRAGMENTS_V13[k]).toContain('the ceiling line and the camera stay exactly');
    expect(FRAGMENT_KEYS_V13).toEqual([...FRAGMENT_KEYS_V12, ...ROOM_STATE_KEYS]);
  });
});

describe('seed 156: the inactive c13 row', () => {
  const sql = readFileSync(
    join(__dirname, '..', '..', '..', 'db', 'seeds', '156_ahs_photo_tools.sql'),
    'utf8',
  );
  it('equals the c13 map, is inserted inactive and touches no other prompt', () => {
    const m = /'room_redesign', 'c13', 'CTO', '(?:[^']|'')*', '',\s*'(\{[\s\S]*?\})', false\)/.exec(
      sql,
    );
    expect(m).not.toBeNull();
    expect(fragmentsV13FromSchema(JSON.parse(m![1]!.replace(/''/g, "'")))).toEqual(
      DEFAULT_FRAGMENTS_V13,
    );
    expect(sql).toContain('ON CONFLICT (capability, version) DO NOTHING;');
    expect(sql).not.toMatch(/active\s*=\s*true|UPDATE ai_prompts|\btrue\)/);
    expect(sql).not.toContain("'room_edit'");
    expect(sql).not.toMatch(/—/);
  });
});
