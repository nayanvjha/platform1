import { ROOM_ANALYSIS_V3_JSON_SCHEMA } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { FakeAdapter } from './fake';
import { INTAKE_FIXTURES } from './intake-fixtures';
import {
  FAKE_PEOPLE_CHECK,
  INTAKE_SYSTEM_PEOPLE,
  PEOPLE_READING_NOTE,
  peopleLeftFor,
  type PeopleCheckPort,
} from './people-check';

/** AI-PEOPLE (D-15): the post-check flags a removal result that still shows people. */

const person = INTAKE_FIXTURES.find((f) => f.name === 'person')!.bytes;
const room = INTAKE_FIXTURES.find((f) => f.name === 'ok')!.bytes;

describe('people post-check', () => {
  it('the fake sees people only in the person fixture', async () => {
    expect(await FAKE_PEOPLE_CHECK.check({ bytes: person })).toEqual({ people_seen: true });
    expect(await FAKE_PEOPLE_CHECK.check({ bytes: room })).toEqual({ people_seen: false });
  });

  it('remove asked: flags a picture that still shows people, clears one that does not', async () => {
    expect(await peopleLeftFor('remove', FAKE_PEOPLE_CHECK, person)).toBe(true);
    expect(await peopleLeftFor('remove', FAKE_PEOPLE_CHECK, room)).toBe(false);
  });

  it('keep asked, no choice, or no checker: nothing is set', async () => {
    expect(await peopleLeftFor('keep', FAKE_PEOPLE_CHECK, person)).toBeUndefined();
    expect(await peopleLeftFor(undefined, FAKE_PEOPLE_CHECK, person)).toBeUndefined();
    expect(await peopleLeftFor('remove', null, person)).toBeUndefined();
  });

  it('a checker that fails leaves it unset (informational, never blocks)', async () => {
    const broken: PeopleCheckPort = {
      name: 'broken',
      check: () => Promise.reject(new Error('down')),
    };
    expect(await peopleLeftFor('remove', broken, person)).toBeUndefined();
  });
});

describe('room reading with people allowed (fake)', () => {
  const read = (system: string, name: string) =>
    new FakeAdapter().analyseImage({
      capability: 'room_analysis',
      model_id: 'fake-vision-1',
      prompt_version: 'p3',
      system,
      user_text: '',
      images: [
        {
          file_id: '00000000-0000-4000-8000-000000000001',
          url: 'fake://x',
          mime: 'image/png',
          width: 16,
          height: 16,
          sha256: INTAKE_FIXTURES.find((f) => f.name === name)!.sha256,
        },
      ],
      schema: ROOM_ANALYSIS_V3_JSON_SCHEMA,
      max_output_tokens: 4000,
    });

  it('without the note the person photo is refused, as before', async () => {
    const out = (await read('sys', 'person')).output as { refusal: unknown };
    expect(out.refusal).toBe('person');
  });

  it('with the note the person photo is read as a room; a document is still refused', async () => {
    const out = (await read(`sys${PEOPLE_READING_NOTE}`, 'person')).output as {
      refusal: unknown;
      visible_furniture: unknown[];
    };
    expect(out.refusal).toBeNull();
    expect(out.visible_furniture.length).toBeGreaterThan(0);
    const doc = (await read(`sys${PEOPLE_READING_NOTE}`, 'document')).output as {
      refusal: unknown;
    };
    expect(doc.refusal).toBe('document');
  });
});

describe('photo check, people variant (fake)', () => {
  const check = (system: string, name: string) =>
    new FakeAdapter().analyseImage({
      capability: 'room_analysis',
      model_id: 'fake-vision-1',
      prompt_version: 'p1',
      system,
      user_text: '',
      images: [
        {
          file_id: '00000000-0000-4000-8000-000000000001',
          url: 'fake://x',
          mime: 'image/png',
          width: 16,
          height: 16,
          sha256: INTAKE_FIXTURES.find((f) => f.name === name)!.sha256,
        },
      ],
      schema: { type: 'object' },
      max_output_tokens: 200,
    });

  it('people are reported, not refused; other refusals and the plain room are unchanged', async () => {
    const out = (n: string) =>
      check(INTAKE_SYSTEM_PEOPLE, n).then((r) => r.output as Record<string, unknown>);
    expect(await out('person')).toMatchObject({ refusal: null, people_present: true });
    expect(await out('ok')).toMatchObject({ refusal: null, people_present: false });
    expect(await out('document')).toMatchObject({ refusal: 'document', people_present: false });
    expect(await out('not-a-room')).toMatchObject({ refusal: 'not_a_room' });
  });

  it('the people variant still refuses a photo of people with no room, and never refuses for people', () => {
    expect(INTAKE_SYSTEM_PEOPLE).toContain('never refuse a photo because it shows people');
    expect(INTAKE_SYSTEM_PEOPLE).toContain('including a photo of people where no room can be seen');
  });

  it('any other system text: the person photo is refused as before, with no people_present', async () => {
    const out = (await check('sys', 'person')).output as Record<string, unknown>;
    expect(out.refusal).toBe('person');
    expect(out).not.toHaveProperty('people_present');
  });
});
