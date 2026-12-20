import type { GenerationSpec } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { FAKE_FEATURES, FAKE_ROOM_V3 } from '../fake';
import {
  DEFAULT_FRAGMENTS_V14,
  DEFAULT_FRAGMENTS_V15,
  INSTRUCTION_MAX,
  PEOPLE_SENTENCES,
  compile,
  specFromControlsV3,
  withPeople,
} from './index';

/** AI-PEOPLE (D-15): the keep and remove sentences on top of any compiler. */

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

const run = (version: 14 | 15, s: GenerationSpec) =>
  compile(
    { ...s, directions: specFromControlsV3(s, null, { reading: FAKE_ROOM_V3 }) },
    FAKE_FEATURES,
    {
      compilerVersion: version,
      fragments: version === 15 ? DEFAULT_FRAGMENTS_V15 : DEFAULT_FRAGMENTS_V14,
      concept: 1,
      roomFacts: FAKE_ROOM_V3,
      provider: 'gemini',
      styleName: 'Japandi',
      input: { width: 1536, height: 2048 },
    },
  );

const WORDS = 'Warm, calm and earthy with cane and linen. '.repeat(30);

describe('people sentences (people/v1)', () => {
  it('no choice: the instruction is exactly as before (same hash, no people section)', () => {
    for (const v of [14, 15] as const) {
      const a = run(v, base());
      const b = run(v, base({ people: undefined }));
      expect(b.instruction_hash).toBe(a.instruction_hash);
      expect(a.sections.some((s) => s.id === 'people')).toBe(false);
    }
  });

  it('remove: leaves people out, estimates what they hid, keeps architecture, before the negative list', () => {
    const r = run(15, base({ people: 'remove' }));
    const ids = r.sections.map((s) => s.id);
    expect(ids).toContain('people');
    expect(ids.indexOf('people')).toBeLessThan(ids.indexOf('negative'));
    const t = PEOPLE_SENTENCES.remove;
    expect(r.instruction).toContain(t);
    for (const w of [
      'leave every person out',
      'plausible continuation',
      'window, door',
      'duplicate',
      'shadow',
    ])
      expect(t).toContain(w);
  });

  it('keep: people unchanged and not restyled; never asks to remove them', () => {
    const r = run(15, base({ people: 'keep' }));
    const t = PEOPLE_SENTENCES.keep;
    expect(r.instruction).toContain(t);
    expect(t).toContain('exactly as they are');
    expect(t).toContain('Do not restyle');
    expect(r.instruction).not.toContain(PEOPLE_SENTENCES.remove);
  });

  it('keep and remove give different instructions from the plain one', () => {
    const plain = run(15, base()).instruction_hash;
    expect(run(15, base({ people: 'keep' })).instruction_hash).not.toBe(plain);
    expect(run(15, base({ people: 'remove' })).instruction_hash).not.toBe(plain);
  });

  it('at the longest member words and a flow the sentence is never cut and the instruction fits', () => {
    for (const s of [
      base({ people: 'remove', prompt_text: WORDS, preservation: 'flexible' }),
      base({ people: 'keep', prompt_text: WORDS, photo_flow: 'room_renovation' }),
      base({ people: 'remove', photo_flow: 'old_home_renewal', photo_pass: 'clear' }),
      base({ people: 'keep', prompt_text: WORDS, photo_flow: 'exterior_redesign' }),
    ]) {
      const r = run(15, s);
      expect(r.instruction).toContain(PEOPLE_SENTENCES[s.people!]);
      expect(r.instruction.length).toBeLessThanOrEqual(INSTRUCTION_MAX);
    }
  });

  it('withPeople never drops the locks or the member words to make room', () => {
    const long = 'x'.repeat(1200);
    const r = withPeople(
      [
        { id: 'system_rules', text: 'Rules.' },
        { id: 'room_facts', text: long },
        { id: 'user_instruction', text: long },
        { id: 'locks', text: 'Keep exactly: the sofa, the walls.' },
        { id: 'preferences', text: long },
        { id: 'negative', text: 'Do not add people.' },
      ],
      [],
      'keep',
    );
    const ids = r.sections.map((s) => s.id);
    expect(ids).toEqual([
      'system_rules',
      'user_instruction',
      'locks',
      'preferences',
      'people',
      'negative',
    ]);
  });

  it('withPeople drops droppable sections, never the people sentence, and marks trimmed', () => {
    const long = 'x'.repeat(1500);
    const r = withPeople(
      [
        { id: 'system_rules', text: 'Rules.' },
        { id: 'style', text: `Style: Japandi. ${long}` },
        { id: 'room_facts', text: long },
        { id: 'preferences', text: long },
        { id: 'negative', text: 'Do not add people.' },
      ],
      [],
      'remove',
    );
    const text = r.sections.map((s) => s.text).join(' ');
    expect(text).toContain(PEOPLE_SENTENCES.remove);
    expect(text.length).toBeLessThanOrEqual(INSTRUCTION_MAX);
    expect(r.warnings).toContain('trimmed');
    expect(r.sections.at(-1)!.id).toBe('negative');
  });
});
