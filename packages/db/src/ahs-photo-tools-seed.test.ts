import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * AHS-P06.1 (seed 156), without a database: `features.ahs_photo_tools` is seeded off in every
 * environment, the c13 prompt row is inserted inactive, and a reseed never undoes a staff change.
 * The migrator test counts the settings row; @tatva/ai keeps the c13 map equal to the code.
 */
const seed = readFileSync(join(__dirname, '..', 'seeds', '156_ahs_photo_tools.sql'), 'utf8');

describe('seed 156: the photo tools switch and the inactive c13 row', () => {
  it('stores features.ahs_photo_tools off, once, without overwriting', () => {
    const rows = [...seed.matchAll(/\('(features\.[a-z0-9_.]+)', '([^']*)'/g)].map((m) => [
      m[1],
      m[2],
    ]);
    expect(rows).toEqual([['features.ahs_photo_tools', '{"enabled":false}']]);
    expect(seed).toMatch(/ON CONFLICT \(key\) DO NOTHING;/);
  });

  it('inserts room_redesign c13 inactive and activates nothing', () => {
    expect(seed).toMatch(/\('room_redesign', 'c13', 'CTO',/);
    expect(seed).toMatch(/', false\)\s*ON CONFLICT \(capability, version\) DO NOTHING;/);
    expect(seed).not.toMatch(/UPDATE ai_prompts|active\s*=\s*true/);
    expect(seed).not.toMatch(/—/);
  });
});
