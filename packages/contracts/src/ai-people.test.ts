import { describe, expect, it } from 'vitest';
import { RoomPhotoCheck } from './ai';
import { ConceptChecks, GenerationSpec, PeopleChoice, WorkspaceSettings } from './workspace';

/** AI-PEOPLE (D-15): the new optional keys, present only while `mvx_ai_people` is on. */

const fileId = '00000000-0000-4000-8000-000000000001';

describe('AI-PEOPLE contracts', () => {
  it('RoomPhotoCheck: people_present is optional and only ever true', () => {
    expect(RoomPhotoCheck.parse({ file_id: fileId, result: 'ok', reasons: [] })).toEqual({
      file_id: fileId,
      result: 'ok',
      reasons: [],
    });
    expect(
      RoomPhotoCheck.parse({ file_id: fileId, result: 'ok', reasons: [], people_present: true }),
    ).toMatchObject({ people_present: true });
    expect(
      RoomPhotoCheck.safeParse({
        file_id: fileId,
        result: 'ok',
        reasons: [],
        people_present: false,
      }).success,
    ).toBe(false);
  });

  it('PeopleChoice is keep or remove; settings and spec accept it, and nothing else', () => {
    expect(PeopleChoice.options).toEqual(['keep', 'remove']);
    expect(WorkspaceSettings.parse({ people: 'keep' })).toEqual({ people: 'keep' });
    expect(WorkspaceSettings.safeParse({ people: 'blur' }).success).toBe(false);
    expect(GenerationSpec.shape.people.safeParse('remove').success).toBe(true);
    expect(GenerationSpec.shape.people.safeParse(undefined).success).toBe(true);
  });

  it('ConceptChecks: people_left is optional', () => {
    const base = { size: true, aspect: true, blank: true, unchanged: true };
    expect(ConceptChecks.parse(base)).toEqual(base);
    expect(ConceptChecks.parse({ ...base, people_left: true })).toMatchObject({
      people_left: true,
    });
  });
});
