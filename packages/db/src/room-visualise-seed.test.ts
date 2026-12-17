import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Room to real (seed 210), without a database: the switch is off and every prompt row is inactive. */
const seed = readFileSync(join(__dirname, '..', 'seeds', '210_room_visualise.sql'), 'utf8');

describe('seed 210: room to real', () => {
  it('stores the switch off, once, without overwriting', () => {
    expect(seed).toContain(`('features.room_visualise', '{"enabled":false}'`);
    expect(seed).toMatch(/ON CONFLICT \(key\) DO NOTHING;/);
    expect(seed).toMatch(/ON CONFLICT \(capability, version\) DO NOTHING;/);
    expect(seed).not.toMatch(/[–—]/);
  });

  it('adds four prompt rows and none of them is active', () => {
    const rows = [...seed.matchAll(/\('([a-z_]+)', '((?:room|change)\.v1)', 'CTO'/g)].map((m) =>
      m.slice(1, 3).join(' '),
    );
    expect(rows).toEqual([
      'plan_render room.v1',
      'design_spec room.v1',
      'room_check room.v1',
      'design_assistant change.v1',
    ]);
    expect(seed.match(/'\{\}', false\)/g)).toHaveLength(4);
    expect(seed).not.toMatch(/, true\)/);
  });
});
