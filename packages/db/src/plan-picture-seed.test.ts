import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * AHS-P07.1 (seed 155), without a database: `features.plan_picture_from_view` is seeded off in
 * every environment, the picture prompt row is inactive (so the active plan_render prompt is
 * unchanged), and a reseed never undoes a staff change. The migrator test counts the setting.
 */
const seed = readFileSync(join(__dirname, '..', 'seeds', '155_plan_picture_from_view.sql'), 'utf8');

describe('seed 155: the picture-from-view switch and prompt row', () => {
  it('stores features.plan_picture_from_view off, once, without overwriting', () => {
    const rows = [...seed.matchAll(/\('(features\.[a-z0-9_.]+)', '([^']*)'/g)].map((m) => [
      m[1],
      m[2],
    ]);
    expect(rows).toEqual([['features.plan_picture_from_view', '{"enabled":false}']]);
    expect(seed).toMatch(/ON CONFLICT \(key\) DO NOTHING;/);
  });

  it('adds one inactive plan_render row picture.p1 with fixed words and no em dash', () => {
    expect(seed).toMatch(/\('plan_render', 'picture\.p1', 'CTO',/);
    expect(seed).toMatch(/'\{\}',\s*false\)\s*ON CONFLICT \(capability, version\) DO NOTHING;/);
    expect(seed).toMatch(/Keep every wall, wall corner, door, window and piece of furniture/);
    expect(seed).not.toMatch(/—/);
  });
});
