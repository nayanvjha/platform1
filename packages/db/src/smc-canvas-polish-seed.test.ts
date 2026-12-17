import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** SMC-15 (seed 224), without a database: the switch is seeded off and a reseed changes nothing. */
const seed = readFileSync(join(__dirname, '..', 'seeds', '224_smc_canvas_polish.sql'), 'utf8');

describe('seed 224: the canvas polish switch', () => {
  it('stores the switch off, once, without overwriting', () => {
    const rows = [...seed.matchAll(/\('([a-z0-9_.]+)', '([^']*)'/g)].map((m) => [m[1], m[2]]);
    expect(rows).toEqual([['features.smc_canvas_polish', '{"enabled":false}']]);
    expect(seed).toMatch(/ON CONFLICT \(key\) DO NOTHING;/);
    expect(seed).not.toMatch(/[–—]/);
  });
});
