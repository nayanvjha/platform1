import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_EDIT_FRAGMENTS, EDIT_FRAGMENT_KEYS_V8, editVersionFrom } from './edit';

describe('seed 162 stores the e8 map (AHS-P06.5)', () => {
  it('equals DEFAULT_EDIT_FRAGMENTS, inactive', () => {
    const sql = readFileSync(
      join(__dirname, '..', '..', '..', 'db', 'seeds', '162_ahs_photo_references.sql'),
      'utf8',
    );
    const e8 = /'e8',[\s\S]*?'(\{"kind":"edit_fragments"[\s\S]*?\})', false\)/.exec(sql);
    const parsed = JSON.parse(e8![1]!.replace(/''/g, "'")) as {
      compiler_version: string;
      fragments: Record<string, string>;
    };
    expect(parsed.compiler_version).toBe('e8');
    expect(Object.keys(parsed.fragments).sort()).toEqual([...EDIT_FRAGMENT_KEYS_V8].sort());
    expect(parsed.fragments).toEqual(DEFAULT_EDIT_FRAGMENTS);
    expect(editVersionFrom(parsed)).toBe('e8');
    expect(sql).not.toMatch(/, true\)/);
  });
});
