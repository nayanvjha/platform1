import {
  DEFAULT_FRAGMENTS_V14,
  DEFAULT_FRAGMENTS_V15,
  DEFAULT_FRAGMENTS_V16,
  fragmentsV14FromSchema,
  fragmentsV15FromSchema,
  fragmentsV16FromSchema,
} from '@tatva/ai';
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

  it('AHS-P06.6: runs compiler 15 and refuses a c14 row as a c15 map', () => {
    expect(WORKSPACE_COMPILER_VERSIONS.has(15)).toBe(true);
    const c15 = { kind: 'compiler_fragments', fragments: DEFAULT_FRAGMENTS_V15 };
    expect(fragmentsV15FromSchema(c15)).toEqual(DEFAULT_FRAGMENTS_V15);
    expect(
      fragmentsV15FromSchema({ kind: 'compiler_fragments', fragments: DEFAULT_FRAGMENTS_V14 }),
    ).toBeNull();
  });

  it('compiler 16: runs through the workspace generation and reads the c15 words from the c16 row', () => {
    expect(WORKSPACE_COMPILER_VERSIONS.has(16)).toBe(true);
    const c16 = {
      kind: 'compiler_fragments',
      compiler_version: 16,
      fragments: DEFAULT_FRAGMENTS_V16,
    };
    expect(fragmentsV16FromSchema(c16)).toEqual(DEFAULT_FRAGMENTS_V15);
    expect(
      fragmentsV16FromSchema({ kind: 'compiler_fragments', fragments: DEFAULT_FRAGMENTS_V14 }),
    ).toBeNull();
  });
});
