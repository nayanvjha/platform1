import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { creditDesk } from './ai-credit';
import { createTempDatabase } from './testing/temp-database';

/** 0478: the credit of an AI provider account, held and counted by the database. */
type Temp = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: Temp;
let tester: string;
let other: string;
const now = new Date('2026-12-27T10:00:00Z');

const credit = (over: object = {}, account = 'claude') =>
  temp.sql`
    INSERT INTO settings (key, value, description)
    VALUES ('ai.credits', ${JSON.stringify({
      testers: [tester],
      accounts: {
        [account]: {
          paise: 1000,
          from: '2026-12-27T00:00:00Z',
          until: '2027-01-27T00:00:00Z',
          who: 'testers',
          person_paise: null,
          ...over,
        },
      },
    })}::text::jsonb, 'test')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const call = (most_paise: number, userId = tester, over: object = {}) => ({
  account: 'claude',
  capability: 'room_talk' as const,
  model_id: 'm',
  most_paise,
  payer: { userId, project: 'p' },
  ...over,
});
const figures = (cost_paise: number) => ({ cost_paise, tokens_in: 1, tokens_out: 1, pictures: 0 });
const told = async () =>
  (
    await temp.sql<{ dedupe_key: string }[]>`
      SELECT dedupe_key FROM notifications WHERE dedupe_key LIKE 'ai_credit:%' ORDER BY created_at`
  ).map((r) => Number(r.dedupe_key.split(':').at(-1)));

beforeAll(async () => {
  temp = await createTempDatabase();
  const user = async (phone: string) =>
    (
      await temp.sql<{ id: string }[]>`
        INSERT INTO users (phone, name, status) VALUES (${phone}, 'Made Up', 'active') RETURNING id`
    )[0]!.id;
  tester = await user('+919044600001');
  other = await user('+919044600002');
  await temp.sql`
    INSERT INTO staff (email, name, role, status, password_hash, totp_secret_encrypted, totp_key_version, totp_enrolled_at)
    SELECT r || '@made.up', r, r::staff_role, 'active', '$argon2id$made-up', 'made-up', 1, now()
      FROM unnest(ARRAY['ops', 'support']) AS r`;
});
afterAll(async () => temp?.drop());
beforeEach(async () => {
  await temp.sql`DELETE FROM ai_credit_calls`;
  await temp.sql`DELETE FROM notifications`;
});

describe('the credit desk', () => {
  const desk = () => creditDesk(temp.sql, () => now);

  it('never holds more than the credit, however many ask at once', async () => {
    await credit({ from: '2020-01-01T00:00:00Z' });
    const all = await Promise.all(Array.from({ length: 30 }, () => desk().hold(call(150))));
    expect(all.filter((r) => r && 'id' in r)).toHaveLength(6);
    expect(all.filter((r) => r && 'refused' in r && r.refused === 'credit_spent')).toHaveLength(24);
    // The rest is only held, so nobody is told that it is used up.
    expect(await told()).toEqual([]);
  });

  it('tells staff once at 50, 75 and 90 percent and when it is used up', async () => {
    await credit({ from: '2020-01-01T00:00:00Z' });
    const spend = async (paise: number) => {
      const held = await desk().hold(call(paise));
      if (held && 'id' in held) await desk().settle(held.id, 'claude', figures(paise));
      return held;
    };
    await spend(490);
    expect(await told()).toEqual([]);
    await spend(20);
    expect(await told()).toEqual([50]);
    await spend(20);
    await spend(400);
    expect(await told()).toEqual([50, 75, 90]);
    expect(await spend(100)).toEqual({ refused: 'credit_spent' });
    await spend(100);
    expect(await told()).toEqual([50, 75, 90, 100]);
  });

  it('keeps the full hold of a call whose cost never came, and the tax of one that did', async () => {
    await credit({ from: '2020-01-01T00:00:00Z', tax_pct: 18 });
    await desk().hold(call(400));
    const held = await desk().hold(call(400));
    if (!held || !('id' in held)) throw new Error('not held');
    await desk().settle(held.id, 'claude', figures(100));
    // Told twice, it counts once.
    await desk().settle(held.id, 'claude', figures(900));
    const rows = await temp.sql`
      SELECT held_paise, cost_paise FROM ai_credit_calls ORDER BY cost_paise NULLS FIRST`;
    expect(rows.map((r) => ({ ...r }))).toEqual([
      { held_paise: 472, cost_paise: null },
      { held_paise: 472, cost_paise: 118 },
    ]);
    expect(await desk().hold(call(400))).toEqual({ refused: 'credit_spent' });
  });

  it('refuses outside its dates, for others, and past one person’s part', async () => {
    const answer = async (over: object, c = call(10)) => {
      await credit(over);
      return desk().hold(c);
    };
    expect(await answer({ from: '2026-12-28T00:00:00Z' })).toEqual({
      refused: 'credit_not_started',
    });
    expect(await answer({ until: '2026-12-27T10:00:00Z' })).toEqual({ refused: 'credit_ended' });
    expect(await answer({}, call(10, other))).toEqual({ refused: 'credit_tester' });
    expect(await answer({}, call(10, tester, { payer: undefined }))).toEqual({
      refused: 'credit_tester',
    });
    expect(await answer({ person_paise: 9 })).toEqual({ refused: 'credit_person' });
    expect(await answer({ who: 'everyone' }, call(10, other))).toHaveProperty('id');
  });

  it('leaves an account without a credit alone, except for what only a credit may pay', async () => {
    await credit({}, 'another');
    expect(await desk().hold(call(10))).toEqual({ refused: 'credit_off' });
    expect(await desk().hold(call(10, tester, { capability: 'design_spec' }))).toBeNull();
  });
});
