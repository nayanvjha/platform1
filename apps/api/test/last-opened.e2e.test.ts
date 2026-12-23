import { randomUUID } from 'node:crypto';
import { HomeProjectDetail, LastOpened } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * INT-08 FR-3: `GET` and `PUT /me/last-project` on the real AppModule. Every name is a test fixture.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let owner: Member;
let stranger: Member;
let pro: Member & { proId: string };
let flat: string;
let office: string;

const API = '/api/v1';
const http = () => request(h.app.getHttpServer());
const read = async (who: Member) =>
  LastOpened.parse(
    (await http().get(`${API}/me/last-project`).set(bearer(who.token)).expect(200)).body,
  ).last;
const open = (who: Member, kind: string, id: string) =>
  http().put(`${API}/me/last-project`).set(bearer(who.token)).send({ kind, id });
const setting = (key: string, on: boolean) =>
  h.db.sql`INSERT INTO settings (key, value, description)
           VALUES (${key}, ${JSON.stringify({ enabled: on })}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const project = async (name: string) =>
  HomeProjectDetail.parse(
    (await http().post(`${API}/home-projects`).set(bearer(owner.token)).send({ name }).expect(201))
      .body,
  ).id;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  k = conversationKit(h, '9433');
  owner = await k.homeowner('Asha Rao', 'homeowner');
  stranger = await k.homeowner('Neha Jain', 'homeowner');
  pro = await k.verifiedPro('Ankit Sharma');
  await h.valkey.flushdb();
  for (const f of ['plan_studio', 'project_spine', 'project_management', 'mvx_journey_notices'])
    await setting(`features.${f}`, true);
  flat = await project('Our flat');
  office = await project('Office');
}, 180_000);
afterAll(async () => {
  if (h) await setting('features.mvx_journey_notices', false);
  await h?.close();
});

describe('INT-08 where a member left off', () => {
  it('is 404 while the switch is off', async () => {
    await setting('features.mvx_journey_notices', false);
    await http().get(`${API}/me/last-project`).set(bearer(owner.token)).expect(404);
    await open(owner, 'project', flat).expect(404);
    await setting('features.mvx_journey_notices', true);
  });

  it('remembers the last one opened, not the last one changed, for that member only', async () => {
    expect(await read(owner)).toBeNull();
    await open(owner, 'project', office).expect(204);
    await open(owner, 'project', flat).expect(204);
    await h.db.sql`UPDATE home_projects SET name = 'Office, new' WHERE id = ${office}`;
    expect(await read(owner)).toEqual({ project_id: flat, name: 'Our flat', job_id: null });
    expect(await read(stranger)).toBeNull();
  });

  it('refuses a project or job that is not the member’s own', async () => {
    await open(stranger, 'project', flat).expect(404);
    await open(owner, 'project', randomUUID()).expect(404);
    await open(owner, 'job', randomUUID()).expect(404);
    await open(owner, 'design', flat).expect(400);
    expect(await read(stranger)).toBeNull();
  });

  it('a job opens its project’s job until it ends, and only for its homeowner', async () => {
    const chat = (await k.enquire(owner.token, pro.proId)).conversation.id;
    await http()
      .post(`${API}/conversations/${chat}/messages`)
      .set(bearer(pro.token))
      .send({ body: 'Hello.', client_msg_id: randomUUID() })
      .expect(201);
    const job = (
      (
        await http()
          .post(`${API}/conversations/${chat}/projects`)
          .set(bearer(pro.token))
          .send({ title: 'Kitchen' })
          .expect(201)
      ).body as { id: string }
    ).id;
    await h.db.sql`UPDATE projects SET home_project_id = NULL WHERE id = ${job}`;
    await open(owner, 'job', job).expect(404); // not on a Project yet
    await h.db.sql`UPDATE projects SET home_project_id = ${flat} WHERE id = ${job}`;
    await open(pro, 'job', job).expect(404);
    await open(owner, 'job', job).expect(204);
    expect(await read(owner)).toEqual({ project_id: flat, name: 'Our flat', job_id: job });
    await h.db.sql`
      UPDATE projects SET status = 'cancelled', cancelled_at = now(), cancel_reason = 'Fixture'
       WHERE id = ${job}`;
    expect(await read(owner)).toEqual({ project_id: flat, name: 'Our flat', job_id: null });
  });

  it('an archived or deleted project is never offered', async () => {
    await open(owner, 'project', flat).expect(204);
    await h.db.sql`UPDATE home_projects SET archived_at = now() WHERE id = ${flat}`;
    expect(await read(owner)).toBeNull();
    await h.db.sql`UPDATE home_projects SET archived_at = NULL WHERE id = ${flat}`;
    expect(await read(owner)).toMatchObject({ project_id: flat });
    await h.db.sql`UPDATE home_projects SET deleted_at = now() WHERE id = ${flat}`;
    expect(await read(owner)).toBeNull();
  });
});
