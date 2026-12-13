import { describe, expect, it } from 'vitest';
import {
  GenerateConceptsRequest,
  TWO_PASS_PHOTO_FLOWS,
  TurnControlsPatch,
  WorkspacePhotoFlow,
  WorkspacePhotoPass,
  WorkspaceSettings,
} from './workspace';

const V = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

describe('AHS-P06.6: the guided photo flows', () => {
  it('settings take the flow optionally; the pass is request only; unknown values fail', () => {
    expect(WorkspacePhotoFlow.options).toEqual([
      'room_renovation',
      'old_home_renewal',
      'exterior_redesign',
    ]);
    expect(TWO_PASS_PHOTO_FLOWS).toEqual(['room_renovation', 'old_home_renewal']);
    expect(WorkspacePhotoPass.options).toEqual(['clear']);
    expect(WorkspaceSettings.safeParse({ photo_flow: 'exterior_redesign' }).success).toBe(true);
    expect(WorkspaceSettings.safeParse({ photo_flow: 'storefront' }).success).toBe(false);
    expect(WorkspaceSettings.safeParse({ photo_pass: 'clear' }).success).toBe(false);
  });

  it('the generate request takes the pass and the chosen first-pass version', () => {
    const base = { settings: { photo_flow: 'room_renovation' }, concepts: 2 };
    expect(GenerateConceptsRequest.safeParse({ ...base, photo_pass: 'clear' }).success).toBe(true);
    expect(GenerateConceptsRequest.safeParse({ ...base, base_version_id: V }).success).toBe(true);
    expect(GenerateConceptsRequest.safeParse({ ...base, photo_pass: 'final' }).success).toBe(false);
    expect(GenerateConceptsRequest.safeParse({ ...base, base_version_id: 'x' }).success).toBe(
      false,
    );
  });

  it('a chat turn can never set the flow', () => {
    expect(TurnControlsPatch.safeParse({ photo_flow: 'room_renovation' }).success).toBe(false);
  });
});
