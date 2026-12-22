import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GenerationSpec } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { FAKE_FEATURES, FAKE_ROOM_V3 } from '../fake';
import {
  DEFAULT_FRAGMENTS_V16,
  DEFAULT_FRAGMENTS_V17,
  FRAGMENT_KEYS_V17,
  INSTRUCTION_MAX,
  compile,
  fragmentsV17FromSchema,
} from './index';

/** Compiler v17 (AI-04): the job block. Every fixture here is synthetic. */

const base = (over: Partial<GenerationSpec> = {}): GenerationSpec => ({
  spec_version: 1,
  room_type: 'auto',
  style_id: null,
  preservation: 'strict',
  prompt_text: 'warm and calm, space for the children',
  lighting: { time_of_day: 'auto', fixtures: 'auto' },
  colour_mood: 'auto',
  furnishing: 'moderate',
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

const run = (version: 16 | 17, spec: GenerationSpec, keepList: string[] = []) =>
  compile(spec, FAKE_FEATURES, {
    compilerVersion: version,
    fragments: version === 17 ? DEFAULT_FRAGMENTS_V17 : DEFAULT_FRAGMENTS_V16,
    concept: 1,
    roomFacts: FAKE_ROOM_V3,
    keepList,
  });

const preservation = (c: ReturnType<typeof compile>) =>
  c.sections.find((s) => s.id === 'preservation')!.text;

const pieces = FAKE_ROOM_V3.furniture.map((f) => f.category.replace(/-/g, ' '));
const RULE = /never in front of a door or window opening and never on stairs/;

describe('compiler v17', () => {
  it('sends exactly what v16 sends with no job, on a first pass and for a house front', () => {
    for (const spec of [
      base(),
      base({ photo_flow: 'room_renovation', photo_pass: 'clear', job: 'furnish' }),
      base({ photo_flow: 'exterior_redesign', job: 'redesign' }),
    ])
      expect(run(17, spec, ['floor']).instruction).toBe(run(16, spec, ['floor']).instruction);
  });

  it('furnish states where furniture may stand, and keeps the preservation words', () => {
    const c = run(17, base({ job: 'furnish' }));
    expect(c.instruction).toContain(DEFAULT_FRAGMENTS_V17['job.furnish']);
    expect(c.instruction).toMatch(RULE);
    expect(preservation(c)).toBe(preservation(run(16, base({ job: 'furnish' }))));
    expect(c.compiler_version).toBe(17);
  });

  it('keep furniture lists the pieces the reading saw', () => {
    expect(pieces.length).toBeGreaterThan(0);
    const c = run(17, base({ job: 'redesign', keep_furniture: true }), [...pieces, 'floor']);
    const job = c.sections.find((s) => (s.id as string) === 'job')!.text;
    expect(job).toContain(DEFAULT_FRAGMENTS_V17['job.keep']);
    for (const p of pieces) expect(job).toContain(p);
    expect(job).toMatch(RULE);
    expect(preservation(c)).toContain('floor');
  });

  it('a redesign that does not keep the furniture says it may be replaced', () => {
    const c = run(17, base({ job: 'redesign', keep_furniture: false }));
    expect(c.instruction).toContain(DEFAULT_FRAGMENTS_V17['job.replace']);
  });

  it('a long sentence gives way before the preservation and placement words', () => {
    const long = base({ job: 'redesign', keep_furniture: true, prompt_text: 'calm '.repeat(400) });
    const c = run(17, long);
    expect(c.instruction.length).toBeLessThanOrEqual(INSTRUCTION_MAX);
    expect(c.instruction).toMatch(RULE);
    expect(preservation(c)).toBe(preservation(run(16, long)));
  });

  it('seed 390 carries exactly the c17 map', () => {
    const seed = readFileSync(
      join(__dirname, '../../../db/seeds/390_room_redesign_c17.sql'),
      'utf8',
    );
    const json = /'(\{"kind":"compiler_fragments".*\})', false\)/.exec(seed)![1]!;
    const parsed = fragmentsV17FromSchema(JSON.parse(json.replace(/''/g, "'")));
    for (const k of FRAGMENT_KEYS_V17) expect(parsed![k]).toBe(DEFAULT_FRAGMENTS_V17[k]);
  });
});
