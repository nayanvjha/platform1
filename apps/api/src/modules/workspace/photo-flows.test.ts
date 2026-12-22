import { describe, expect, it } from 'vitest';
import type { ApiError } from '../../common/errors/api-error';
import {
  PHOTO_FLOWS_MIN_COMPILER,
  checkPhotoFlow,
  checkRedesignTools,
  flowBaseOf,
  withoutPhotoTools,
} from './redesign-tools';
import {
  WORKSPACE_COMPILER_VERSION_V15,
  WORKSPACE_COMPILER_VERSION_V16,
  WORKSPACE_PROMPT_VERSION_V15,
  WORKSPACE_PROMPT_VERSION_V16,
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
const V = { id: 'v1', file_id: 'f1' };

describe('guided photo flows in the API (AHS-P06.6)', () => {
  it('drops the flow while the switch is off, keeping the rest', () => {
    expect(withoutPhotoTools({ photo_flow: 'exterior_redesign', concepts: 2 })).toEqual({
      concepts: 2,
    });
  });

  it('c15 maps to compiler 15; a flow needs it active, else 503 not_set_up', () => {
    expect(workspaceCompiler(WORKSPACE_PROMPT_VERSION_V15)).toEqual({
      promptVersion: 'c15',
      compilerVersion: WORKSPACE_COMPILER_VERSION_V15,
    });
    expect(PHOTO_FLOWS_MIN_COMPILER).toBe(15);
    const e = err(() => checkRedesignTools({ photo_flow: 'room_renovation', references: [] }, 14));
    expect(e?.code).toBe('AI_DISABLED');
    expect(
      err(() => checkRedesignTools({ photo_flow: 'room_renovation', references: [] }, 15)),
    ).toBeNull();
    // No flow: compiler 14 still serves the c14 tools as before.
    expect(
      err(() => checkRedesignTools({ photo_tool: 'soft_furnishing', references: [] }, 14)),
    ).toBeNull();
  });

  it('c16 maps to compiler 16 and counts as c15 for the flows and the tools', () => {
    expect(workspaceCompiler(WORKSPACE_PROMPT_VERSION_V16)).toEqual({
      promptVersion: 'c16',
      compilerVersion: WORKSPACE_COMPILER_VERSION_V16,
    });
    expect(WORKSPACE_COMPILER_VERSION_V16).toBe(16);
    const v = WORKSPACE_COMPILER_VERSION_V16;
    expect(
      err(() => checkRedesignTools({ photo_flow: 'room_renovation', references: [] }, v)),
    ).toBeNull();
    expect(
      err(() => checkRedesignTools({ photo_tool: 'soft_furnishing', references: [] }, v)),
    ).toBeNull();
  });

  it('the pass and "Continue from this" belong to a two-pass flow, never together or with locks', () => {
    const ok = { locked: false, baseVersionId: undefined, pass: undefined };
    expect(err(() => checkPhotoFlow({ ...ok, flow: undefined }))).toBeNull();
    expect(err(() => checkPhotoFlow({ ...ok, flow: 'room_renovation', pass: 'clear' }))).toBeNull();
    expect(
      err(() => checkPhotoFlow({ ...ok, flow: 'old_home_renewal', baseVersionId: 'v1' })),
    ).toBeNull();
    for (const bad of [
      { ...ok, flow: 'exterior_redesign' as const, pass: 'clear' as const },
      { ...ok, flow: undefined, baseVersionId: 'v1' },
      { ...ok, flow: 'room_renovation' as const, pass: 'clear' as const, baseVersionId: 'v1' },
      { ...ok, flow: 'room_renovation' as const, pass: 'clear' as const, locked: true },
    ])
      expect(err(() => checkPhotoFlow(bad))?.code).toBe('VALIDATION_FAILED');
  });

  it('the design pass starts only from a first-pass picture of the same flow in this project', () => {
    expect(flowBaseOf(V, { flow: 'room_renovation', pass: 'clear' }, 'room_renovation')).toEqual({
      versionId: 'v1',
      fileId: 'f1',
    });
    for (const [version, made, flow] of [
      [null, { flow: 'room_renovation', pass: 'clear' }, 'room_renovation'],
      [V, null, 'room_renovation'],
      // A design-pass picture, an older picture with no pass, another flow's first pass.
      [V, { flow: 'room_renovation', pass: null }, 'room_renovation'],
      [V, { flow: null, pass: null }, 'room_renovation'],
      [V, { flow: 'old_home_renewal', pass: 'clear' }, 'room_renovation'],
      [V, { flow: 'room_renovation', pass: 'clear' }, undefined],
    ] as const) {
      const e = err(() => flowBaseOf(version, made, flow));
      expect(e?.code).toBe('VALIDATION_FAILED');
    }
  });
});
