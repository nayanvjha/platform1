import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The palette colours (`--tv-color-...`) are the same in the light and the dark theme, so light text
 * of the dark theme can land on a light fill. These pages use only colours that change with it.
 */
const HERE = join(__dirname, '..');
const sheets = (dir: string): string[] =>
  readdirSync(join(HERE, dir), { withFileTypes: true }).flatMap((f) =>
    f.isDirectory()
      ? sheets(join(dir, f.name))
      : f.name.endsWith('.css')
        ? [join(dir, f.name)]
        : [],
  );

describe('the planned room in the dark theme', () => {
  it.each(['room', 'room-view', 'member/firm'].flatMap(sheets))(
    '%s takes every colour from the theme',
    (file) => {
      expect(readFileSync(join(HERE, file), 'utf8').match(/--tv-color-[a-z0-9-]+/g)).toBeNull();
    },
  );
});
