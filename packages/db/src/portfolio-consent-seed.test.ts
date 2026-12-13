import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * P2.6 (seed 143), without a database: `features.portfolio_consent` is seeded off in every
 * environment and a reseed never undoes a staff change. The migrator test counts the row.
 */
const seed = readFileSync(join(__dirname, '..', 'seeds', '143_portfolio_consent.sql'), 'utf8');

describe('seed 143: the portfolio consent switch', () => {
  it('stores features.portfolio_consent off, once, without overwriting', () => {
    const rows = [...seed.matchAll(/\('([a-z0-9_.]+)', '([^']*)'/g)].map((m) => [m[1], m[2]]);
    expect(rows).toEqual([['features.portfolio_consent', '{"enabled":false}']]);
    expect(JSON.parse(rows[0]![1]!)).toEqual({ enabled: false });
    expect(seed).toMatch(/ON CONFLICT \(key\) DO NOTHING;/);
    expect(seed).not.toMatch(/\u2014/);
  });
});
