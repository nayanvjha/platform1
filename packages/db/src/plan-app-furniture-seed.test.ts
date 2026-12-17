import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * P2.13 (seed 145), without a database: `features.plan_app_furniture` is seeded off in every
 * environment and a reseed never undoes a staff change. The migrator test counts the row.
 */
const seed = readFileSync(join(__dirname, '..', 'seeds', '145_plan_app_furniture.sql'), 'utf8');

describe('seed 145: the phone plan furniture switch', () => {
  it('stores features.plan_app_furniture off, once, without overwriting', () => {
    const rows = [...seed.matchAll(/\('([a-z0-9_.]+)', '([^']*)'/g)].map((m) => [m[1], m[2]]);
    expect(rows).toEqual([['features.plan_app_furniture', '{"enabled":false}']]);
    expect(JSON.parse(rows[0]![1]!)).toEqual({ enabled: false });
    expect(seed).toMatch(/ON CONFLICT \(key\) DO NOTHING;/);
    expect(seed).not.toMatch(/\u2014/);
  });
});
