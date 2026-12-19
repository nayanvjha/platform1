import { randomUUID } from 'node:crypto';
import { Pipeline, PipelineLead, ProMetrics } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CONV, conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * HZ-10: the professional's pipeline and metrics. The stage follows facts (a reply moves New to
 * Contacted), a hand move stands, an accepted job is always Won, a note is private, another
 * professional cannot touch the lead, and a median is hidden below 10 requests. TEST FIXTURES only.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let pro: { token: string; userId: string; proId: string };
let other: { token: string; userId: string; proId: string };
let ho: { token: string; userId: string };
let convId: string;
const setFlag = (key: string, enabled: boolean) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify({ enabled })}::jsonb, 'test')
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const get = (token: string, path: string) =>
  request(k.server()).get(`/api/v1/professionals/me${path}`).set(bearer(token));
const patchStage = (token: string, id: string, stage: string) =>
  request(k.server())
    .patch(`/api/v1/professionals/me/conversations/${id}/stage`)
    .set(bearer(token))
    .send({ stage });
const putNote = (token: string, id: string, body: string | null) =>
  request(k.server())
    .put(`/api/v1/professionals/me/conversations/${id}/note`)
    .set(bearer(token))
    .send({ body });
const lead = async () =>
  Pipeline.parse((await get(pro.token, '/pipeline').expect(200)).body).leads.find(
    (l) => l.conversation_id === convId,
  )!;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  k = conversationKit(h, '9882');
  pro = await k.verifiedPro('Meera Shah');
  other = await k.verifiedPro('Nikhil Rao');
  ho = await k.homeowner('Asha Rao', 'homeowner');
  await setFlag('features.mvx_pro_pipeline', true);
  convId = (await k.enquire(ho.token, pro.proId)).conversation.id;
});
afterAll(async () => {
  await h?.close();
});

describe('pipeline', () => {
  it('is 404 while the switch is off, and for a homeowner', async () => {
    await setFlag('features.mvx_pro_pipeline', false);
    expect((await get(pro.token, '/pipeline')).status).toBe(404);
    await setFlag('features.mvx_pro_pipeline', true);
    expect((await get(ho.token, '/pipeline')).status).toBeGreaterThanOrEqual(400);
  });

  it('starts a new enquiry in New and moves it to Contacted by the first reply', async () => {
    const first = await lead();
    expect(first).toMatchObject({
      stage: 'new',
      manual: false,
      homeowner_first_name: 'Asha',
      note: null,
    });
    await request(k.server())
      .post(`${CONV}/${convId}/messages`)
      .set(bearer(pro.token))
      .send({ body: 'Happy to help. When can we talk?', client_msg_id: randomUUID() })
      .expect(201);
    expect((await lead()).stage).toBe('contacted');
  });

  it('counts leads per stage, every stage present', async () => {
    const p = Pipeline.parse((await get(pro.token, '/pipeline').expect(200)).body);
    expect(Object.keys(p.counts).sort()).toEqual(
      ['contacted', 'lost', 'negotiating', 'new', 'quote_sent', 'site_visit', 'won'].sort(),
    );
    expect(p.counts.contacted).toBe(1);
  });

  it('lets the professional move it by hand and records the move', async () => {
    const moved = PipelineLead.parse(
      (await patchStage(pro.token, convId, 'site_visit').expect(200)).body,
    );
    expect(moved).toMatchObject({ stage: 'site_visit', manual: true });
    const [e] = await h.db.sql<{ from_stage: string; to_stage: string }[]>`
      SELECT from_stage, to_stage FROM lead_stage_events WHERE conversation_id = ${convId}`;
    expect(e).toMatchObject({ from_stage: 'contacted', to_stage: 'site_visit' });
    expect((await patchStage(pro.token, convId, 'nonsense')).status).toBe(400);
  });

  it('keeps a private note, and another professional cannot reach the lead', async () => {
    const noted = PipelineLead.parse(
      (await putNote(pro.token, convId, 'Call after Diwali').expect(200)).body,
    );
    expect(noted.note).toBe('Call after Diwali');
    expect((await putNote(pro.token, convId, 'x'.repeat(501))).status).toBe(400);
    expect((await patchStage(other.token, convId, 'won')).status).toBe(404);
    expect((await putNote(other.token, convId, 'mine')).status).toBe(404);
    const theirs = Pipeline.parse((await get(other.token, '/pipeline').expect(200)).body);
    expect(theirs.leads).toHaveLength(0);
    await putNote(pro.token, convId, null).expect(200);
    expect((await lead()).note).toBeNull();
  });

  it('says Reply due only after 24 hours with no reply', async () => {
    const c2 = (await k.enquire((await k.homeowner('Ravi Kumar', 'homeowner')).token, pro.proId))
      .conversation.id;
    const find = async () =>
      Pipeline.parse((await get(pro.token, '/pipeline').expect(200)).body).leads.find(
        (l) => l.conversation_id === c2,
      )!;
    expect((await find()).reply_due).toBe(false);
    await h.db
      .sql`UPDATE conversations SET created_at = now() - interval '2 days' WHERE id = ${c2}`;
    expect((await find()).reply_due).toBe(true);
    // Unanswered leads come first.
    const p = Pipeline.parse((await get(pro.token, '/pipeline').expect(200)).body);
    expect(p.leads[0]!.conversation_id).toBe(c2);
    expect(p.reply_due).toBe(1);
  });

  it('an accepted job is always Won and cannot be moved away', async () => {
    const [prj] = await h.db.sql<{ id: string }[]>`
      INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                            accepted_estimate_version, accepted_at, created_by_user_id)
      VALUES (${convId}, ${ho.userId}, ${pro.proId}, 'Kitchen', 'active', 1, now(), ${pro.userId})
      RETURNING id`;
    expect(prj).toBeTruthy();
    expect((await lead()).stage).toBe('won');
    expect((await patchStage(pro.token, convId, 'lost')).status).toBe(409);
  });

  it('hides the median and the rate below 10 requests, and counts what it can', async () => {
    const m = ProMetrics.parse((await get(pro.token, '/metrics').expect(200)).body);
    expect(m.median_first_reply_s).toBeNull();
    expect(m.reply_rate_percent).toBeNull();
    expect(m.requests_received_30d).toBeGreaterThanOrEqual(2);
    expect(m.jobs_won_90d).toBe(1);
    expect(m.note).toMatch(/replying sooner/);
  });
});
