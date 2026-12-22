import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * HZ-10: a private lead note must never reach the homeowner. Besides the response sweep in
 * pipeline.e2e, this pins who may touch the table at all, so a new export, notification or log that
 * reads it fails here and has to be looked at.
 */
const ROOT = join(__dirname, '../../../../..');
const ALLOWED = [
  'apps/api/src/modules/conversations/pipeline.service.ts',
  'apps/worker/src/jobs/deletion.ts',
  'packages/db/src/schema.ts',
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === 'node_modules' || name === 'dist') return [];
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('lead notes', () => {
  it('are read and written only by the pipeline service and account deletion', () => {
    const found = ['apps/api/src', 'apps/worker/src', 'packages/db/src']
      .flatMap((d) => files(join(ROOT, d)))
      .filter((f) => /lead_notes|leadNotes\b/.test(readFileSync(f, 'utf8')))
      .map((f) => relative(ROOT, f))
      .sort();
    expect(found).toEqual(ALLOWED);
  });
});
