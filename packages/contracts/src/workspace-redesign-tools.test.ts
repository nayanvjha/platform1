import { describe, expect, it } from 'vitest';
import {
  TurnControlsPatch,
  WorkspaceBaseKind,
  WorkspaceRedesignTool,
  WorkspaceSettings,
} from './workspace';

describe('AHS-P06.5 part 2: the redesign tool and the base kind', () => {
  it('settings take them optionally; unknown values fail', () => {
    expect(WorkspaceRedesignTool.options).toEqual([
      'style_from_reference',
      'furnish_with_items',
      'soft_furnishing',
    ]);
    expect(WorkspaceBaseKind.options).toEqual(['sketch', 'white_model']);
    expect(
      WorkspaceSettings.safeParse({ photo_tool: 'furnish_with_items', base_kind: 'sketch' })
        .success,
    ).toBe(true);
    expect(WorkspaceSettings.safeParse({}).success).toBe(true);
    expect(WorkspaceSettings.safeParse({ photo_tool: 'collage' }).success).toBe(false);
    expect(WorkspaceSettings.safeParse({ base_kind: 'photo' }).success).toBe(false);
  });

  it('a chat turn can never set them', () => {
    expect(TurnControlsPatch.safeParse({ photo_tool: 'furnish_with_items' }).success).toBe(false);
    expect(TurnControlsPatch.safeParse({ base_kind: 'sketch' }).success).toBe(false);
  });
});
