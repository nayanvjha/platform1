import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * HZ-01 (seed 227 and migration 0213), without a database: both switches are stored off, the four
 * missing trades arrive as drafts so production's public trade list does not change on merge, and
 * a reseed never undoes a staff change.
 */
const read = (...p: string[]) => readFileSync(join(__dirname, '..', ...p), 'utf8');
const seed = read('seeds', '227_mvx_pro_registration.sql');
const migration = read('migrations', '0213_professional_registration_v2.sql');

describe('seed 227: registration v2', () => {
  it('stores both switches off, once, without overwriting', () => {
    const rows = [...seed.matchAll(/\('(features\.[a-z0-9_]+)', '([^']*)'/g)].map((m) => [
      m[1],
      m[2],
    ]);
    expect(rows).toEqual([
      ['features.mvx_pro_registration_v2', '{"enabled":false}'],
      ['features.mvx_pro_registration_web', '{"enabled":false}'],
    ]);
    expect(seed).toMatch(/ON CONFLICT \(key\) DO NOTHING;/);
  });

  it('adds the four missing trades as drafts, never active, and never overwrites a staff change', () => {
    const trades = [...seed.matchAll(/\('([a-z-]+)', '[^']+', \d+, '([a-z]+)'/g)].map((m) => [
      m[1],
      m[2],
    ]);
    expect(trades).toEqual([
      ['full-home-interiors', 'draft'],
      ['waterproofing', 'draft'],
      ['landscape', 'draft'],
      ['vastu-consultants', 'draft'],
    ]);
    expect(seed).toMatch(/ON CONFLICT \(slug\) DO NOTHING;/);
  });

  it('migration 0213 only adds: no drop, no rename, no type change', () => {
    expect(migration).not.toMatch(/\bDROP\b|\bRENAME\b|ALTER COLUMN [a-z_]+ TYPE/i);
    expect(migration).toMatch(/CREATE TABLE professional_styles/);
    expect(migration).toMatch(/CREATE TABLE professional_pincodes/);
    expect(migration).toMatch(/\^\[1-9\]\[0-9\]\{5\}\$/);
  });

  it('has no em dash', () => {
    expect(seed + migration).not.toMatch(/—/);
  });
});
