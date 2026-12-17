import type { Sql } from 'postgres';
import { describe, expect, it } from 'vitest';
import { aiSettings } from './settings';

/** One `settings` row, as a newer release or staff left it. */
const row = (value: unknown) => (() => Promise.resolve([{ value }])) as unknown as Sql;
const limit = { count: 5, period_days: 1, warn_at: 4 };

describe('the Tatva AI settings the worker reads before every job', () => {
  it('leaves out a capability a newer release named, instead of failing the job', async () => {
    const route = { primary: 'fake', model_id: 'fake-text-1', region: 'local' };
    expect(await aiSettings.routes(row({ plan_edit: route, a_later_one: route }))).toEqual({
      plan_edit: route,
    });
    expect(await aiSettings.limits(row({ plan_edit: limit, a_later_one: limit }))).toMatchObject({
      plan_edit: limit,
    });
  });

  it('counts search_parse in the same seven days as the API when no limit is stored', async () => {
    expect((await aiSettings.limits(row({})))?.search_parse?.period_days).toBe(7);
    expect((await aiSettings.limits(row({ search_parse: limit })))?.search_parse).toEqual(limit);
  });
});
