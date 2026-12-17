import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** SMC-26 (seed 225), without a database: the switch is seeded off and a reseed changes nothing. */
const seed = readFileSync(join(__dirname, '..', 'seeds', '225_smc_journey.sql'), 'utf8');

describe('seed 225: the home journey switch', () => {
  it('stores the switch off, once, without overwriting', () => {
    const rows = [...seed.matchAll(/\('([a-z0-9_.]+)', '([^']*)'/g)].map((m) => [m[1], m[2]]);
    expect(rows).toEqual([['features.smc_journey', '{"enabled":false}']]);
    expect(seed).toMatch(/ON CONFLICT \(key\) DO NOTHING;/);
    expect(seed).not.toMatch(/[–—]/);
  });
});
