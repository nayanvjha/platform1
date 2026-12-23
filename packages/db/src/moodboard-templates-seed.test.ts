import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** MB-02 AC-1 (seed 272), without a database: enough starter templates, over enough rooms and styles. */
const seed = readFileSync(join(__dirname, '..', 'seeds', '272_mvx_moodboard_brief.sql'), 'utf8');
const rows = [
  ...seed.matchAll(
    /VALUES \('([0-9a-f-]{36})', '(\w+)', '\w+', ARRAY\[([^\]]*)\]::text\[\], ARRAY\[([^\]]*)\]::room_type\[\]\)/g,
  ),
];
const names = (i: number) =>
  new Set(rows.flatMap((r) => [...r[i]!.matchAll(/'([^']+)'/g)].map((m) => m[1]!)));

describe('seed 272: starter moodboards', () => {
  it('has 12 templates over at least 10 rooms and 6 styles, each a draft staff publish', () => {
    expect(new Set(rows.map((r) => r[1])).size).toBe(12);
    expect(names(3).size).toBeGreaterThanOrEqual(6);
    expect(names(4).size).toBeGreaterThanOrEqual(10);
    expect(new Set(rows.map((r) => r[2]))).toEqual(new Set(['draft']));
  });
});
