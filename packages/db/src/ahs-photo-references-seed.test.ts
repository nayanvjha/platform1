import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * AHS-P06.5 (seed 162), without a database: the room_edit e8 row is inserted inactive, nothing is
 * activated, no switch or setting is written, and a reseed never undoes a staff change. @tatva/ai
 * keeps the e8 map equal to the code.
 */
const seed = readFileSync(join(__dirname, '..', 'seeds', '162_ahs_photo_references.sql'), 'utf8');

describe('seed 162: the inactive room_edit e8 row', () => {
  it('inserts room_edit e8 inactive and activates nothing', () => {
    expect(seed).toMatch(/\('room_edit', 'e8', 'CTO',/);
    expect(seed).toMatch(/', false\)\s*ON CONFLICT \(capability, version\) DO NOTHING;/);
    expect(seed).not.toMatch(/UPDATE ai_prompts|active\s*=\s*true/);
    expect(seed).not.toMatch(/INSERT INTO settings/);
    expect(seed).not.toMatch(/—/);
  });
});
