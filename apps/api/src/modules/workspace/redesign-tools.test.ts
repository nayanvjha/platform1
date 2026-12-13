import { describe, expect, it } from 'vitest';
import { ApiError } from '../../common/errors/api-error';
import {
  REDESIGN_TOOLS_MIN_COMPILER,
  checkRedesignTools,
  checkToolReferences,
  withoutPhotoTools,
} from './redesign-tools';
import {
  WORKSPACE_COMPILER_VERSION_V14,
  WORKSPACE_PROMPT_VERSION_V14,
  workspaceCompiler,
} from './workspace.service';

const err = (f: () => void): ApiError | null => {
  try {
    f();
    return null;
  } catch (e) {
    return e as ApiError;
  }
};

describe('redesign-side photo tools in the API (AHS-P06.5 part 2)', () => {
  it('drops the room state, tool and base kind while the switch is off, keeping the rest', () => {
    expect(
      withoutPhotoTools({
        room_type: 'bedroom_master',
        room_state: 'old',
        photo_tool: 'furnish_with_items',
        base_kind: 'sketch',
        concepts: 2,
      }),
    ).toEqual({ room_type: 'bedroom_master', concepts: 2 });
  });

  it('c14 is the compiler that states them', () => {
    expect(workspaceCompiler(WORKSPACE_PROMPT_VERSION_V14)).toEqual({
      promptVersion: 'c14',
      compilerVersion: 14,
    });
    expect(WORKSPACE_COMPILER_VERSION_V14).toBe(REDESIGN_TOOLS_MIN_COMPILER);
  });

  it('answers not_set_up while c13 or older is active, and nothing without a tool', () => {
    const refs = [{ role: 'furniture' as const }];
    expect(err(() => checkRedesignTools({ references: [] }, 13))).toBeNull();
    for (const c of [
      { photo_tool: 'furnish_with_items' as const, references: refs },
      { base_kind: 'white_model' as const, references: [] },
    ]) {
      const e = err(() => checkRedesignTools(c, 13));
      expect(e).toBeInstanceOf(ApiError);
      expect(e!.code).toBe('AI_DISABLED');
      expect(err(() => checkRedesignTools(c, 14))).toBeNull();
    }
  });

  it('needs the tool reference: a style picture, a furniture picture; soft furnishings none', () => {
    const bad = err(() => checkToolReferences('furnish_with_items', [{ role: 'style' }]));
    expect(bad?.code).toBe('VALIDATION_FAILED');
    expect(
      err(() => checkToolReferences('style_from_reference', [{ role: 'material' }]))?.code,
    ).toBe('VALIDATION_FAILED');
    expect(err(() => checkToolReferences('style_from_reference', [{ role: 'style' }]))).toBeNull();
    expect(err(() => checkToolReferences('soft_furnishing', []))).toBeNull();
    expect(err(() => checkToolReferences(undefined, []))).toBeNull();
  });
});
