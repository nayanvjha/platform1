import { randomUUID } from 'node:crypto';
import { ErrorEnvelope, ReportCreated } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { conversationKit } from './conversations';
import { bearer } from './member';

/**
 * PT-10 part 1 (FR-2, FR-4): the reason "Shows my home or my details" (`privacy`, migration 0284).
 * While `mvx_moderation_v2` is off the API refuses it and reporting is unchanged; on, one privacy
 * report holds a holdable item at once and the hold names privacy, while the other reasons still
 * wait for the distinct-reporter threshold.
 */

const REPORTS = '/api/v1/reports';

let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let pro: Member & { proId: string };
let asha: Member;
let bharat: Member;

const overrides = (o: Record<string, boolean>) => h.db.sql`
  INSERT INTO settings (key, value) VALUES ('features.flags', ${JSON.stringify({ overrides: o })}::jsonb)
  ON CONFLICT (key) DO UPDATE SET value = excluded.value`;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  k = conversationKit(h, '9886');
  await h.valkey.flushdb();
  pro = await k.kit.professional('Meera Shah');
  await h.db.sql`UPDATE professionals SET verification_status = 'verified', verified_at = now()
                 WHERE id = ${pro.proId}`;
  asha = await k.homeowner('Asha Verma', 'homeowner');
  bharat = await k.homeowner('Bharat Joshi', 'homeowner');
});

afterAll(async () => {
  await h?.close();
});

const report = (token: string, body: object) =>
  request(k.server())
    .post(REPORTS)
    .set(bearer(token))
    .set('Idempotency-Key', randomUUID())
    .send(body);

async function publishedProject(title: string) {
  await h.valkey.flushdb();
  return k.kit.published(pro.token, 1, title);
}

const statusOf = async (id: string) =>
  (await h.db.sql<{ status: string }[]>`SELECT status FROM portfolio_projects WHERE id = ${id}`)[0]!
    .status;

describe('privacy reports (PT-10)', () => {
  it('refuses the privacy reason while mvx_moderation_v2 is off; nothing is filed or held', async () => {
    await overrides({ mvx_moderation_v2: false });
    const project = await publishedProject('Bedroom in teak');
    const res = await report(asha.token, {
      target_type: 'portfolio_project',
      target_id: project.id,
      reason: 'privacy',
    }).expect(400);
    expect(ErrorEnvelope.parse(res.body).error.details).toMatchObject({
      field: 'reason',
      rule: 'not_available',
    });
    const [n] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM reports WHERE target_id = ${project.id}`;
    expect(n!.n).toBe(0);
    expect(await statusOf(project.id)).toBe('published');
  });

  it('with the switch on, one privacy report holds the item at once and names privacy', async () => {
    await overrides({ mvx_moderation_v2: true });
    const project = await publishedProject('Hall with my family photos');
    const id = ReportCreated.parse(
      (
        await report(asha.token, {
          target_type: 'portfolio_project',
          target_id: project.id,
          reason: 'privacy',
        }).expect(201)
      ).body,
    ).report_id;
    expect(await statusOf(project.id)).toBe('held_for_review');
    const actions = await h.db.sql`
      SELECT source, action, reason_code, report_id FROM moderation_actions
       WHERE target_type = 'portfolio_project' AND target_id = ${project.id}`;
    expect(actions).toEqual([
      { source: 'automated', action: 'hold', reason_code: 'privacy', report_id: id },
    ]);
    const [r] = await h.db.sql<{ severity: string; reason: string }[]>`
      SELECT severity, reason FROM reports WHERE id = ${id}`;
    expect(r).toEqual({ severity: 'high', reason: 'privacy' });
  });

  it('holds the item at once for every one of five privacy reports (AC-2)', async () => {
    await overrides({ mvx_moderation_v2: true });
    for (const [i, title] of ['Den', 'Balcony', 'Study', 'Foyer', 'Pooja room'].entries()) {
      const project = await publishedProject(title);
      expect(await statusOf(project.id)).toBe('published');
      await report((i % 2 ? asha : bharat).token, {
        target_type: 'portfolio_project',
        target_id: project.id,
        reason: 'privacy',
      }).expect(201);
      expect(await statusOf(project.id)).toBe('held_for_review');
    }
  });

  it('with the switch on, other reasons still wait for the threshold', async () => {
    await overrides({ mvx_moderation_v2: true });
    const project = await publishedProject('Kitchen in oak');
    await report(asha.token, {
      target_type: 'portfolio_project',
      target_id: project.id,
      reason: 'spam',
    }).expect(201);
    await report(bharat.token, {
      target_type: 'portfolio_project',
      target_id: project.id,
      reason: 'copyright',
    }).expect(201);
    expect(await statusOf(project.id)).toBe('published');
  });

  it('a person is never held: a privacy report only raises severity', async () => {
    await overrides({ mvx_moderation_v2: true });
    const id = ReportCreated.parse(
      (
        await report(bharat.token, {
          target_type: 'user',
          professional_id: pro.proId,
          reason: 'privacy',
        }).expect(201)
      ).body,
    ).report_id;
    const actions = await h.db.sql`
      SELECT id FROM moderation_actions WHERE report_id = ${id}`;
    expect(actions).toEqual([]);
  });
});
