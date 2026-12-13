import { describe, expect, it } from 'vitest';
import { RedesignVersion } from '@tatva/contracts';
import {
  sourceOf,
  summariseInstruction,
  versionSources,
  withMeta,
  withSource,
} from './version-meta';

describe('summariseInstruction (G-12 history line)', () => {
  it('keeps short words, collapsing whitespace', () => {
    expect(summariseInstruction('  Warm   and calm,\n more plants ')).toBe(
      'Warm and calm, more plants',
    );
  });

  it('is null for nothing written', () => {
    expect(summariseInstruction('')).toBeNull();
    expect(summariseInstruction('   \n ')).toBeNull();
    expect(summariseInstruction(null)).toBeNull();
    expect(summariseInstruction(42)).toBeNull();
  });

  it('cuts a long line at a word near 80 characters with an ellipsis, never an em dash', () => {
    const long =
      'Make the sofa a deep teal velvet, add brass floor lamps on both sides and a jute rug under the table';
    const out = summariseInstruction(long)!;
    expect(out.length).toBeLessThanOrEqual(81);
    expect(out.endsWith('…')).toBe(true);
    expect(out).not.toContain('—');
    expect(long.startsWith(out.slice(0, -1))).toBe(true);
    expect(out.slice(0, -1).endsWith(' ')).toBe(false);
  });

  it('cuts one very long word at the limit', () => {
    const out = summariseInstruction('x'.repeat(200))!;
    expect(out).toBe(`${'x'.repeat(80)}…`);
  });
});

describe('withMeta', () => {
  it('adds the fields to versions it knows and leaves others as they are', () => {
    const v = { id: 'a' } as never;
    const w = { id: 'b' } as never;
    const out = withMeta([v, w], new Map([['a', { instruction_summary: 'Hi', model: null }]]));
    expect(out[0]).toEqual({ id: 'a', instruction_summary: 'Hi', model: null });
    expect(out[1]).toEqual({ id: 'b' });
  });
});

describe('AHS-P06.4: picture source and the stale rule', () => {
  const PLAN = '7b0c5a2e-3d4f-4e5a-9b6c-1d2e3f4a5b6c';
  const src = (plan_version: unknown, plan_id: unknown = PLAN) => ({
    plan_id,
    plan_version,
    spec_hashes: [],
    camera_hash: 'a'.repeat(64),
  });

  it('is not stale while the plan is still at the version the picture was made from', () => {
    expect(sourceOf({ id: 'v', source: src(12), current_version: 12 })).toEqual({
      source: { plan_id: PLAN, plan_version: 12 },
      stale: false,
    });
  });

  it('is stale once the plan has a newer saved version', () => {
    expect(sourceOf({ id: 'v', source: src(12), current_version: 13 })).toEqual({
      source: { plan_id: PLAN, plan_version: 12 },
      stale: true,
    });
  });

  it('gives no source when the caller cannot read the plan, or the source is malformed', () => {
    const none = { source: null, stale: false };
    expect(sourceOf({ id: 'v', source: src(12), current_version: null })).toEqual(none);
    expect(sourceOf({ id: 'v', source: null, current_version: 3 })).toEqual(none);
    expect(sourceOf({ id: 'v', source: src('12'), current_version: 13 })).toEqual(none);
    expect(sourceOf({ id: 'v', source: src(0), current_version: 13 })).toEqual(none);
    expect(sourceOf({ id: 'v', source: src(12, 5), current_version: 13 })).toEqual(none);
  });

  it('reads the current version as a number (a driver may hand back a string)', () => {
    expect(
      sourceOf({ id: 'v', source: src(2), current_version: '3' as unknown as number }).stale,
    ).toBe(true);
  });

  it('adds source and stale to every version and keeps the payload valid', () => {
    const base = {
      id: '11111111-1111-4111-8111-111111111111',
      project_id: '22222222-2222-4222-8222-222222222222',
      number: 2,
      kind: 'ai_redesign' as const,
      file_id: '33333333-3333-4333-8333-333333333333',
      original_file_id: '44444444-4444-4444-8444-444444444444',
      made_with_ai: true,
      run_id: null,
      source_version_id: null,
      note: null,
      is_current: true,
      created_at: '2026-12-13T10:00:00.000Z',
    };
    const other = { ...base, id: '55555555-5555-4555-8555-555555555555', number: 3 };
    const out = withSource(
      [base, other],
      new Map([[base.id, { source: { plan_id: PLAN, plan_version: 4 }, stale: true }]]),
    );
    expect(out[0]).toMatchObject({ source: { plan_id: PLAN, plan_version: 4 }, stale: true });
    expect(out[1]).toMatchObject({ source: null, stale: false });
    for (const v of out) expect(RedesignVersion.safeParse(v).success).toBe(true);
  });

  it('asks the database once, scoped to the project and the caller', async () => {
    const calls: unknown[][] = [];
    const sql = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      calls.push([strings.join('?'), ...values]);
      return Promise.resolve([
        { id: 'a', source: src(1), current_version: 2 },
        { id: 'b', source: src(2), current_version: 2 },
      ]);
    }) as unknown as Parameters<typeof versionSources>[0];
    const map = await versionSources(sql, 'project-1', 'user-1');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('project-1');
    expect(calls[0]).toContain('user-1');
    expect(map.get('a')?.stale).toBe(true);
    expect(map.get('b')?.stale).toBe(false);
  });
});
