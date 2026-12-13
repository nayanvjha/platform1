import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * AHS-P06.6 (seed 167), without a database: the room_redesign c15 row is inserted inactive,
 * nothing is activated, no switch or setting is written, and a reseed never undoes a staff change.
 * @tatva/ai keeps the c15 map equal to the code.
 */
const seed = readFileSync(join(__dirname, '..', 'seeds', '167_ahs_photo_flows.sql'), 'utf8');

describe('seed 167: the inactive room_redesign c15 row', () => {
  it('inserts room_redesign c15 inactive and activates nothing', () => {
    expect(seed).toMatch(/\('room_redesign', 'c15', 'CTO',/);
    expect(seed).toMatch(/', false\)\s*ON CONFLICT \(capability, version\) DO NOTHING;/);
    expect(seed).not.toMatch(/UPDATE ai_prompts|active\s*=\s*true/);
    expect(seed).not.toMatch(/INSERT INTO settings/);
    expect(seed).not.toMatch(/'room_edit'/);
    expect(seed).not.toMatch(/—/);
  });
});
