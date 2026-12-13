import { DEFAULT_FRAGMENTS_V14, fragmentsV14FromSchema } from '@tatva/ai';
import { describe, expect, it } from 'vitest';
import { WORKSPACE_COMPILER_VERSIONS } from './run';

describe('workspace compilers the worker runs (AHS-P06.5 part 2)', () => {
  it('runs compiler 14 through the workspace generation, like 2 to 13', () => {
    for (let v = 2; v <= 14; v += 1) expect(WORKSPACE_COMPILER_VERSIONS.has(v), `c${v}`).toBe(true);
    expect(WORKSPACE_COMPILER_VERSIONS.has(1)).toBe(false);
  });

  it('reads a stored c14 row and refuses a c13 row as a c14 map', () => {
    const c14 = { kind: 'compiler_fragments', fragments: DEFAULT_FRAGMENTS_V14 };
    expect(fragmentsV14FromSchema(c14)).toEqual(DEFAULT_FRAGMENTS_V14);
    const { 'tool.furnish_with_items': _gone, ...c13ish } = DEFAULT_FRAGMENTS_V14;
    expect(fragmentsV14FromSchema({ kind: 'compiler_fragments', fragments: c13ish })).toBeNull();
  });
});
