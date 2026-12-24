import { FEATURE_FLAGS } from '@tatva/contracts';
import { createTempDatabase } from '@tatva/db/testing';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * QA-09 FR-1 (AC-3): the switch matrix, built from the registry and a freshly migrated and seeded
 * database. It checks that every switch with a stored value has a seeded default, and with
 * `QA_SWITCH_MATRIX=<file.csv>` writes the matrix. Staging and production columns are filled only
 * from answers of `GET /api/v1/app/features` saved by the person running it
 * (`QA_STAGING_FLAGS`, `QA_PRODUCTION_FLAGS`); "rollback tested" is always left for that person.
 * `QA_PROMPTS=<folder>` adds the switch names the prompts use and the registry does not.
 */
let db: Awaited<ReturnType<typeof createTempDatabase>>;
const stored = new Map<string, Record<string, unknown>>();

beforeAll(async () => {
  db = await createTempDatabase();
  for (const r of await db.sql<{ key: string; value: Record<string, unknown> }[]>`
    SELECT key, value FROM settings`)
    stored.set(r.key, r.value);
});
afterAll(async () => {
  await db?.drop();
});

const defaults = (def: (typeof FEATURE_FLAGS)[number]) =>
  def.backing.map((b) => stored.get(b.key)?.[b.field]);

function live(file: string | undefined): Record<string, { state: string }> {
  if (!file) return {};
  const body = JSON.parse(readFileSync(file, 'utf8')) as {
    flags: Record<string, { state: string }>;
  };
  return body.flags;
}

function promptSwitches(dir: string | undefined): Set<string> {
  const names = new Set<string>();
  if (!dir || !existsSync(dir)) return names;
  for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' }))
    if (f.endsWith('.md'))
      for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/\bmvx_[a-z0-9_]+\b/g))
        names.add(m[0]);
  return names;
}

describe('the switch matrix', () => {
  it('has a seeded default for every switch that stores one', () => {
    const missing = FEATURE_FLAGS.filter((d) =>
      defaults(d).some((v) => typeof v !== 'boolean'),
    ).map((d) => d.id);
    expect(missing).toEqual([]);
  });

  it('writes the matrix when asked', () => {
    const intended = JSON.parse(
      readFileSync(join(__dirname, '../../../docs/feature-switches.json'), 'utf8'),
    ) as { switches: { id: string; staging: string; production: string }[] };
    const byId = new Map(intended.switches.map((s) => [s.id, s]));
    const staging = live(process.env.QA_STAGING_FLAGS);
    const production = live(process.env.QA_PRODUCTION_FLAGS);
    const prompts = promptSwitches(process.env.QA_PROMPTS);
    const cell = (v: string | undefined) => `"${(v ?? '').replaceAll('"', '""')}"`;
    const rows = FEATURE_FLAGS.map((d) => [
      d.id,
      /^([A-Z]+-\d+)/.exec(d.note)?.[1] ?? '',
      d.backing.length === 0 ? 'no stored value' : defaults(d).every(Boolean) ? 'on' : 'off',
      byId.get(d.id)?.staging,
      byId.get(d.id)?.production,
      staging[d.id]?.state,
      production[d.id]?.state,
      '',
      d.testingDefault === false ? 'gate, read the registry note' : '',
      prompts.size === 0 ? '' : prompts.has(d.id) ? 'yes' : 'no',
    ]);
    const known = new Set<string>(FEATURE_FLAGS.map((d) => d.id));
    for (const name of [...prompts].filter((n) => !known.has(n)).sort())
      rows.push([name, '', 'not in the registry', '', '', '', '', '', '', 'yes']);
    const header =
      'switch,owner prompt,default,intended staging,intended production,staging stored,production,rollback tested,founder gate,named in a prompt';
    expect(rows.length).toBeGreaterThanOrEqual(FEATURE_FLAGS.length);
    if (process.env.QA_SWITCH_MATRIX)
      writeFileSync(
        process.env.QA_SWITCH_MATRIX,
        [header, ...rows.map((r) => r.map(cell).join(','))].join('\n') + '\n',
      );
  });
});
