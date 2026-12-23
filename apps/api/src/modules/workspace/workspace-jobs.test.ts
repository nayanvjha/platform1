import { FAKE_ROOM_V3 } from '@tatva/ai';
import {
  applyJob,
  jobSuggestion,
  roomStateSuggestion,
  type WorkspaceReading,
  type WorkspaceSettings,
} from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { withoutJob, withoutPhotoTools } from './redesign-tools';
import {
  WORKSPACE_COMPILER_VERSION_V17,
  WORKSPACE_PROMPT_VERSION_V17,
  keptFurniture,
  workspaceCompiler,
} from './workspace.service';

const stored: WorkspaceSettings = {
  job: 'redesign',
  keep_furniture: true,
  room_state: 'furnished',
  concepts: 2,
};

const reading = (over: Partial<WorkspaceReading> = {}) =>
  ({ status: 'done', v3: FAKE_ROOM_V3, edits: {}, refusal: null, ...over }) as WorkspaceReading;

describe('AI-04 room jobs in the API', () => {
  it('drops the job fields while either switch is off', () => {
    expect(withoutJob(stored)).toEqual({ room_state: 'furnished', concepts: 2 });
    expect(withoutPhotoTools(stored)).toEqual({ concepts: 2 });
  });

  it('writes the job keys only with the job cards and the photo tools on', () => {
    expect(applyJob({}, 'furnish', true, true)).toMatchObject({
      job: 'furnish',
      room_state: 'finished_empty',
      furnishing: 'moderate',
      preservation: 'strict',
    });
    expect(applyJob({}, 'furnish', false, true)).not.toHaveProperty('job');
    expect(applyJob({}, 'furnish', true, false)).not.toHaveProperty('job');
    expect(applyJob(stored, 'furnish', true, true)).not.toHaveProperty('keep_furniture');
  });

  it('suggests what the room is now, in words only', () => {
    const empty = { ...FAKE_ROOM_V3, furniture: [] };
    expect(roomStateSuggestion(empty)?.room_state_suggestion).toBe('finished_empty');
    expect(roomStateSuggestion(FAKE_ROOM_V3)?.room_state_suggestion).toBe('furnished');
    expect(Object.keys(roomStateSuggestion(FAKE_ROOM_V3)!)).toEqual([
      'room_state_suggestion',
      'confidence_label',
    ]);
    expect(roomStateSuggestion(null)).toBeNull();
    expect(
      jobSuggestion({ status: 'done', v3: FAKE_ROOM_V3, room_state_suggestion: 'bare_shell' }),
    ).toBe('furnish');
  });

  it('keeps the furniture the reading saw, and nothing from an unusable reading', () => {
    expect(keptFurniture(reading()).length).toBe(FAKE_ROOM_V3.furniture.length);
    expect(keptFurniture(reading({ refusal: 'not_a_room' }))).toEqual([]);
    expect(keptFurniture(null)).toEqual([]);
  });

  it('c17 maps to compiler 17', () => {
    expect(workspaceCompiler(WORKSPACE_PROMPT_VERSION_V17)).toEqual({
      promptVersion: 'c17',
      compilerVersion: WORKSPACE_COMPILER_VERSION_V17,
    });
  });
});
