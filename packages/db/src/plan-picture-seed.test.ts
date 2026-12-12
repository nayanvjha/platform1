import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PLAN_PICTURE_COMPILER_VERSION,
  PLAN_PICTURE_PROMPT_VERSION,
  PLAN_PICTURE_PROMPT_VERSION_P1,
} from '@tatva/contracts';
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

/**
 * AHS-P07.2 (seed 158): the picture.p2 row, inactive, starts with picture.p1's fixed words word for
 * word and names the compiler the code carries (`PLAN_PICTURE_COMPILER_VERSION`).
 */
const seed158 = readFileSync(
  join(__dirname, '..', 'seeds', '158_plan_picture_prompt_p2.sql'),
  'utf8',
);
const templateOf = (sql: string, version: string) => {
  const m = sql.match(
    new RegExp(
      `\\('plan_render', '${version.replace('.', '\\.')}', 'CTO',\\s*'(?:[^']|'')*',\\s*'((?:[^']|'')*)'`,
    ),
  );
  return m?.[1] ?? null;
};

describe('seed 158: the picture.p2 prompt row', () => {
  it('is one inactive plan_render row naming the code compiler, with no setting', () => {
    expect(seed158).not.toMatch(/INSERT INTO settings/);
    expect(seed158).toMatch(
      new RegExp(
        `'\\{"compiler":"${PLAN_PICTURE_COMPILER_VERSION}"\\}',\\s*false\\)\\s*ON CONFLICT \\(capability, version\\) DO NOTHING;`,
      ),
    );
    expect(PLAN_PICTURE_PROMPT_VERSION).toBe('picture.p2');
    expect(seed158).not.toMatch(/—/);
  });

  it("starts with picture.p1's fixed words, unchanged; the added words hold no digit", () => {
    const p1 = templateOf(seed, PLAN_PICTURE_PROMPT_VERSION_P1);
    const p2 = templateOf(seed158, PLAN_PICTURE_PROMPT_VERSION);
    expect(p1).toBeTruthy();
    expect(p2!.startsWith(`${p1} `)).toBe(true);
    expect(p2!.slice(p1!.length)).not.toMatch(/\d/);
  });
});
