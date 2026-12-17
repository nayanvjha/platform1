import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** SMC-07 (seed 222), without a database: the switch is seeded off and a reseed changes nothing. */
const seed = readFileSync(join(__dirname, '..', 'seeds', '222_smc_search_suggest.sql'), 'utf8');

describe('seed 222: the search suggestions and city filter switch', () => {
  it('stores the switch off, once, without overwriting', () => {
    const rows = [...seed.matchAll(/\('([a-z0-9_.]+)', '([^']*)'/g)].map((m) => [m[1], m[2]]);
    expect(rows).toEqual([['features.smc_search_suggest', '{"enabled":false}']]);
    expect(seed).toMatch(/ON CONFLICT \(key\) DO NOTHING;/);
    expect(seed).not.toMatch(/[\u2013\u2014]/);
  });
});
