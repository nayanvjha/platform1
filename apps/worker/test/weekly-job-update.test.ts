import { connectAs, createTempDatabase } from '@tatva/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runWeeklyJobUpdates } from '../src/jobs/weekly-job-update';

/** INT-06 FR-7, AC-7: one counted line per running job per week, with the worker's own rights. */
let temp: Awaited<ReturnType<typeof createTempDatabase>>;
let worker: ReturnType<typeof connectAs>;
let running: string;

const flag = (enabled: boolean) => temp.sql`
  UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = 'features.mvx_job_start'`;
const lines = () => temp.sql<{ project_id: string; payload: Record<string, unknown> }[]>`
  SELECT project_id, payload FROM project_events WHERE payload->>'change' = 'weekly_update'
   ORDER BY payload->>'week'`;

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
  const [category] = await temp.sql<{ id: string }[]>`
    SELECT id FROM categories WHERE slug = 'painters'`;
  const [pro] = await temp.sql<{ id: string }[]>`
    INSERT INTO professionals (user_id, slug, display_name, primary_category_id)
    VALUES (${proUser}, 'fixture-weekly', 'Fixture Pro', ${category!.id}) RETURNING id`;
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
      VALUES (${running}, gen_random_uuid(), ${i + 1}, ${`Stage ${i + 1}`}, '', current_date,
              current_date, 1, ${status}, ${status === 'confirmed' ? new Date().toISOString() : null},
              ${status === 'confirmed' ? new Date().toISOString() : null},
              ${status === 'confirmed' ? new Date().toISOString() : null})`;
  // One issue still being fixed counts as open; one already accepted does not.
  for (const status of ['in_progress', 'accepted'])
    await temp.sql`
      INSERT INTO project_issues (project_id, kind, title, severity, owner_user_id, raised_by_user_id,
                                  due_date, status, started_at, fixed_at, fixed_by_user_id,
                                  accepted_at, accepted_by_user_id)
      VALUES (${running}, 'snag', 'Loose hinge', 'minor', ${proUser}, ${home}, current_date, ${status},
              now(), ${status === 'accepted' ? new Date().toISOString() : null},
              ${status === 'accepted' ? proUser : null},
              ${status === 'accepted' ? new Date().toISOString() : null},
              ${status === 'accepted' ? home : null})`;
});
afterAll(async () => {
  await worker?.end();
  await temp?.drop();
});

describe('weekly job update (INT-06)', () => {
  const monday = (week: number) => new Date(Date.UTC(2026, 11, 7 + week * 7, 3, 30));

  it('writes nothing while the switch is off', async () => {
    await flag(false);
    expect(await runWeeklyJobUpdates(worker, monday(0))).toEqual({ written: 0 });
    expect(await lines()).toHaveLength(0);
  });

  it('writes one line a week for a running job, however often it runs', async () => {
    await flag(true);
    for (const week of [0, 1, 2]) {
      expect(await runWeeklyJobUpdates(worker, monday(week))).toEqual({ written: 1 });
      expect(await runWeeklyJobUpdates(worker, monday(week))).toEqual({ written: 0 });
    }
    const rows = await lines();
    expect(rows.map((r) => r.project_id)).toEqual([running, running, running]);
    expect(rows[0]!.payload).toEqual({
      change: 'weekly_update',
      week: '2026-W50',
      confirmed: 1,
      milestones: 3,
      open_issues: 1,
    });
    await flag(false);
  });
});
