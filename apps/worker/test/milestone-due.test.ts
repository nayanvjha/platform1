import { connectAs, createTempDatabase } from '@tatva/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMilestoneDue } from '../src/jobs/milestone-due';

/** INT-08 FR-5: both sides hear once that a milestone is due in two days, with the worker's own rights. */
let temp: Awaited<ReturnType<typeof createTempDatabase>>;
let worker: ReturnType<typeof connectAs>;
let running: string;

const flag = (enabled: boolean) => temp.sql`
  UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = 'features.mvx_journey_notices'`;
const notices = () => temp.sql<{ user_id: string; title: string; deep_link: string }[]>`
  SELECT user_id, title, deep_link FROM notifications WHERE event_code = 'NTF-27' ORDER BY title, user_id`;
let sides: string[];

beforeAll(async () => {
  temp = await createTempDatabase();
  worker = connectAs(temp.url, 'tatva_worker');
  const user = async (n: number) =>
    (
      await temp.sql<{ id: string }[]>`
        INSERT INTO users (phone, name, status, active_role)
        VALUES (${`+919800007${n}00`}, ${`Fixture ${n}`}, 'active', 'homeowner') RETURNING id`
    )[0]!.id;
  const [home, proUser] = [await user(1), await user(2)];
  sides = [home, proUser];
  const [category] = await temp.sql<{ id: string }[]>`
    SELECT id FROM categories WHERE slug = 'painters'`;
  const [pro] = await temp.sql<{ id: string }[]>`
    INSERT INTO professionals (user_id, slug, display_name, primary_category_id)
    VALUES (${proUser}, 'fixture-due', 'Fixture Pro', ${category!.id}) RETURNING id`;
  const [chat] = await temp.sql<{ id: string }[]>`
    INSERT INTO conversations (homeowner_user_id, professional_id, status, first_reply_at)
    VALUES (${home}, ${pro!.id}, 'active', now()) RETURNING id`;
  const job = async (status: string) =>
    (
      await temp.sql<{ id: string }[]>`
        INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                              accepted_estimate_version, accepted_at, cancelled_at, created_by_user_id)
        VALUES (${chat!.id}, ${home}, ${pro!.id}, 'Kitchen', ${status}, 1, now(),
                ${status === 'cancelled' ? new Date().toISOString() : null}, ${proUser}) RETURNING id`
    )[0]!.id;
  await job('cancelled');
  running = await job('active');
  for (const [i, status] of ['confirmed', 'planned', 'planned'].entries())
    await temp.sql`
      INSERT INTO project_milestones (project_id, milestone_key, seq, title, agreed_condition,
                                      planned_date, due_date, estimate_version, status, started_at,
                                      submitted_at, confirmed_at)
      VALUES (${running}, gen_random_uuid(), ${i + 1}, ${`Stage ${i + 1}`}, '', '2026-12-25',
              '2026-12-25', 1, ${status}, ${status === 'confirmed' ? new Date().toISOString() : null},
              ${status === 'confirmed' ? new Date().toISOString() : null},
              ${status === 'confirmed' ? new Date().toISOString() : null})`;
});
afterAll(async () => {
  await worker?.end();
  await temp?.drop();
});

describe('milestone due in two days (INT-08)', () => {
  /** 09:00 in India on 23 December. */
  const now = new Date('2026-12-23T03:30:00Z');

  it('writes nothing while the switch is off', async () => {
    await flag(false);
    expect(await runMilestoneDue(worker, now)).toEqual({ sent: 0 });
  });

  it('tells both sides once per unfinished milestone, however often it runs', async () => {
    await flag(true);
    // Three stages share the date; the confirmed one is left out. Two stages, two people.
    expect(await runMilestoneDue(worker, now)).toEqual({ sent: 4 });
    expect(await runMilestoneDue(worker, now)).toEqual({ sent: 0 });
    const rows = await notices();
    expect(new Set(rows.map((r) => r.user_id))).toEqual(new Set(sides));
    expect(rows.every((r) => r.deep_link.startsWith(`/record/${running}/milestones/`))).toBe(true);
    expect(rows.map((r) => r.title)).not.toContain('Stage 1 is due in 2 days');
  });

  it('a milestone that moves is announced again for its new date only', async () => {
    await temp.sql`UPDATE project_milestones SET due_date = '2026-12-30' WHERE title = 'Stage 2'`;
    expect(await runMilestoneDue(worker, now)).toEqual({ sent: 0 });
    expect(await runMilestoneDue(worker, new Date('2026-12-28T03:30:00Z'))).toEqual({ sent: 2 });
  });

  it('says nothing across a block', async () => {
    await temp.sql`UPDATE project_milestones SET due_date = '2027-01-10' WHERE title = 'Stage 3'`;
    await temp.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${sides[0]!}, ${sides[1]!})`;
    expect(await runMilestoneDue(worker, new Date('2027-01-08T03:30:00Z'))).toEqual({ sent: 0 });
  });
});
