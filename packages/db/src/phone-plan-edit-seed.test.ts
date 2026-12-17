import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * AHS-P08.2 (seed 165), without a database: `features.phone_plan_edit` is seeded off in every
 * environment and a reseed never undoes a staff change (D-AHS-17). The migrator test reads the row.
 */
const seed = readFileSync(join(__dirname, '..', 'seeds', '165_phone_plan_edit.sql'), 'utf8');

describe('seed 165: the phone plan editing switch', () => {
  it('stores features.phone_plan_edit off, once, without overwriting', () => {
    const rows = [...seed.matchAll(/\('(features\.[a-z0-9_.]+)', '([^']*)'/g)].map((m) => [
      m[1],
      m[2],
    ]);
    expect(rows).toEqual([['features.phone_plan_edit', '{"enabled":false}']]);
    expect(seed).toMatch(/ON CONFLICT \(key\) DO NOTHING;/);
  });

  it('changes nothing else: one insert, no update, no other table, no em dash', () => {
    expect(seed.match(/INSERT INTO/g)).toHaveLength(1);
    expect(seed).toMatch(/INSERT INTO settings \(key, value, description\)/);
    expect(seed).not.toMatch(/\bUPDATE\b|\bDELETE\b|"enabled":\s*true/);
    expect(seed).not.toMatch(/—/);
  });
});
