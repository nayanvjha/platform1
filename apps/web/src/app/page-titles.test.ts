import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

/** The root layout adds " · Tatva" to a plain title, so one that already says "| Tatva" is absolute. */
it('no page says Tatva twice in its title', () => {
  const root = join(__dirname, 'site');
  const twice = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((f) => /(page|layout)\.tsx$/.test(f))
    .filter((f) => /title: (['"`])[^\n]*\| Tatva\1/.test(readFileSync(join(root, f), 'utf8')));
  expect(twice).toEqual([]);
});
