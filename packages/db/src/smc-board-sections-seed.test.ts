import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** SMC-01 (seed 194), without a database: both switches are seeded off and a reseed changes nothing. */
const seed = readFileSync(join(__dirname, '..', 'seeds', '194_smc_board_sections.sql'), 'utf8');

describe('seed 194: the board sections switches', () => {
  it('stores both switches off, once, without overwriting', () => {
    const rows = [...seed.matchAll(/\('([a-z0-9_.]+)', '([^']*)'/g)].map((m) => [m[1], m[2]]);
    expect(rows).toEqual([
      ['features.smc_board_sections', '{"enabled":false}'],
      ['features.smc_board_discovery', '{"enabled":false}'],
    ]);
    expect(seed).toMatch(/ON CONFLICT \(key\) DO NOTHING;/);
    expect(seed).not.toMatch(/[–—]/);
  });
});
