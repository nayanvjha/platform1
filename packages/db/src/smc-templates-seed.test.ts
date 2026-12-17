import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** SMC-02 (seed 220), without a database: the switch is seeded off and a reseed changes nothing. */
const seed = readFileSync(join(__dirname, '..', 'seeds', '220_smc_templates.sql'), 'utf8');

describe('seed 220: the templates switch', () => {
  it('stores the switch off, once, without overwriting', () => {
    const rows = [...seed.matchAll(/\('([a-z0-9_.]+)', '([^']*)'/g)].map((m) => [m[1], m[2]]);
    expect(rows).toEqual([
      ['features.smc_templates', '{"enabled":false}'],
      ['canvas.template_author', '{"user_id":null}'],
    ]);
    expect(seed).toMatch(/ON CONFLICT \(key\) DO NOTHING;/);
    expect(seed).not.toMatch(/[–—]/);
  });
});
