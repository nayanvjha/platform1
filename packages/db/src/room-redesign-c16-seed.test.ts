import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Compiler v16 (seed 376), without a database: the room_redesign c16 row is inserted inactive with
 * `compiler_version: 16`, nothing is activated, no switch or setting is written, and a reseed never
 * undoes a staff change. @tatva/ai keeps the c16 map equal to the code (the c15 words).
 */
const seed = readFileSync(join(__dirname, '..', 'seeds', '376_room_redesign_c16.sql'), 'utf8');

describe('seed 376: the inactive room_redesign c16 row', () => {
  it('inserts room_redesign c16 inactive and activates nothing', () => {
    expect(seed).toMatch(/\('room_redesign', 'c16', 'CTO',/);
    expect(seed).toContain('"compiler_version":16');
    expect(seed).toMatch(/', false\)\s*ON CONFLICT \(capability, version\) DO NOTHING;/);
    expect(seed).not.toMatch(/UPDATE ai_prompts|active\s*=\s*true/);
    expect(seed).not.toMatch(/INSERT INTO settings/);
    expect(seed).not.toMatch(/'room_edit'/);
    expect(seed).not.toMatch(/\u2014/);
  });
});
