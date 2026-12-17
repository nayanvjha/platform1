import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * SMC-17 (seed 168), without a database: `features.smc_design_layer` is seeded off in every
 * environment and a reseed never undoes a staff change. The migrator test counts the row.
 */
const seed = readFileSync(join(__dirname, '..', 'seeds', '168_smc_design_layer.sql'), 'utf8');

describe('seed 168: the SMC design layer switch', () => {
  it('stores features.smc_design_layer off, once, without overwriting', () => {
    const rows = [...seed.matchAll(/\('([a-z0-9_.]+)', '([^']*)'/g)].map((m) => [m[1], m[2]]);
    expect(rows).toEqual([['features.smc_design_layer', '{"enabled":false}']]);
    expect(JSON.parse(rows[0]![1]!)).toEqual({ enabled: false });
    expect(seed).toMatch(/ON CONFLICT \(key\) DO NOTHING;/);
    expect(seed).not.toMatch(/[\u2013\u2014]/);
  });
});
