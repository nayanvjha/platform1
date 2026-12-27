import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** A rule's source holds our own file paths and decision ids; a person reads it through `plainSource`. */
describe('a rule source on screen', () => {
  it('is never drawn as it is stored', () => {
    const files = readdirSync(__dirname).filter((f) => f.endsWith('.tsx') && !f.includes('.test.'));
    const raw = files.flatMap((f) =>
      readFileSync(join(__dirname, f), 'utf8')
        .split('\n')
        .filter((l) => /(Source: |screening; )\$\{(f|limit|cf\.limit)\.source\}/.test(l))
        .map((l) => `${f}: ${l.trim()}`),
    );
    expect(files.length).toBeGreaterThan(20);
    expect(raw).toEqual([]);
  });
});
