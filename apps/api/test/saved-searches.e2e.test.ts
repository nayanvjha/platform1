import { SavedSearch, SavedSearchList, SAVED_SEARCH_LIMIT } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/** HZ-06: saved directory searches. Private, limited to 10, 404 while off. TEST FIXTURES only. */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let a: { token: string; userId: string };
let b: { token: string; userId: string };
const setFlag = (enabled: boolean) =>
  h.db.sql`INSERT INTO settings (key, value, description)
           VALUES ('features.mvx_saved_searches', ${JSON.stringify({ enabled })}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const url = '/api/v1/me/saved-searches';
const save = (token: string, name: string, query: unknown = { budget_band: '5_to_15l' }) =>
  request(k.server()).post(url).set(bearer(token)).send({ name, query });

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  k = conversationKit(h, '9883');
  a = await k.homeowner('Asha Rao', 'homeowner');
  b = await k.homeowner('Ravi Kumar', 'homeowner');
  await setFlag(true);
});
afterAll(async () => {
  await h?.close();
});

describe('saved directory searches', () => {
  it('is 404 while the switch is off', async () => {
    await setFlag(false);
    await request(k.server()).get(url).set(bearer(a.token)).expect(404);
    await setFlag(true);
  });

  it('saves, lists newest first and runs back the same filters', async () => {
    const one = SavedSearch.parse((await save(a.token, 'Kitchen, 5 to 15 lakh').expect(201)).body);
    expect(one.query).toEqual({ budget_band: '5_to_15l' });
    await save(a.token, 'Hindi speaking', { languages: ['hi'], pincode: '560038' }).expect(201);
    const list = SavedSearchList.parse(
      (await request(k.server()).get(url).set(bearer(a.token)).expect(200)).body,
    );
    expect(list.searches.map((s) => s.name)).toEqual(['Hindi speaking', 'Kitchen, 5 to 15 lakh']);
  });

  it('refuses a cursor, a count flag, an empty name and an unknown key', async () => {
    await save(a.token, 'x', { cursor: 'abc' }).expect(400);
    await save(a.token, 'x', { count_only: true }).expect(400);
    await save(a.token, '   ').expect(400);
    await save(a.token, 'x', { rating: 5 }).expect(400);
  });

  it('is private: another member sees nothing and cannot delete it', async () => {
    const mine = SavedSearchList.parse(
      (await request(k.server()).get(url).set(bearer(a.token)).expect(200)).body,
    );
    const theirs = SavedSearchList.parse(
      (await request(k.server()).get(url).set(bearer(b.token)).expect(200)).body,
    );
    expect(theirs.searches).toHaveLength(0);
    await request(k.server())
      .delete(`${url}/${mine.searches[0]!.id}`)
      .set(bearer(b.token))
      .expect(404);
    await request(k.server())
      .delete(`${url}/${mine.searches[0]!.id}`)
      .set(bearer(a.token))
      .expect(204);
  });

  it("keeps a search for one of the member's own projects, and tells only a client that asks", async () => {
    const project = async (owner: string, name: string) =>
      (
        await h.db.sql<{ id: string }[]>`
          INSERT INTO home_projects (owner_user_id, name) VALUES (${owner}, ${name}) RETURNING id`
      )[0]!.id;
    const mine = await project(a.userId, 'Our flat');
    const theirs = await project(b.userId, 'Not mine');
    // Shared with the member as an editor: still not their own.
    await h.db.sql`INSERT INTO project_members (project_id, user_id, role, status, invited_by)
                   VALUES (${theirs}, ${a.userId}, 'editor', 'active', ${b.userId})`;
    const tie = (home_project_id: string) =>
      request(k.server())
        .post(url)
        .set(bearer(a.token))
        .send({ name: 'For the flat', query: { budget_band: '5_to_15l' }, home_project_id });
    await tie(theirs).expect(404);
    await tie('00000000-0000-4000-8000-000000000000').expect(404);
    const made = SavedSearch.parse((await tie(mine).expect(201)).body);
    expect(made.home_project).toEqual({ id: mine, name: 'Our flat' });

    const read = async (path: string) => {
      const res = await request(k.server()).get(path).set(bearer(a.token)).expect(200);
      return SavedSearchList.parse(res.body).searches.find((x) => x.id === made.id)!;
    };
    // An installed app reads a strict shape: no new key unless asked.
    expect(Object.keys(await read(url)).sort()).toEqual(['created_at', 'id', 'name', 'query']);
    expect((await read(`${url}?include=project`)).home_project).toEqual({
      id: mine,
      name: 'Our flat',
    });
    // The project deleted: the search stays, without it.
    await h.db.sql`UPDATE home_projects SET deleted_at = now() WHERE id = ${mine}`;
    expect((await read(`${url}?include=project`)).home_project).toBeNull();
    await h.db.sql`DELETE FROM home_projects WHERE id = ${mine}`;
    expect((await read(`${url}?include=project`)).home_project).toBeNull();
    // A save that names no project answers the old shape.
    const plain = (await save(a.token, 'Plain').expect(201)).body;
    expect(plain).not.toHaveProperty('home_project');
    for (const s of [made.id, plain.id as string])
      await request(k.server()).delete(`${url}/${s}`).set(bearer(a.token)).expect(204);
  });

  it('stops at the limit with 409', async () => {
    const have = SavedSearchList.parse(
      (await request(k.server()).get(url).set(bearer(a.token)).expect(200)).body,
    ).searches.length;
    for (let i = have; i < SAVED_SEARCH_LIMIT; i += 1)
      await save(a.token, `Search ${i}`).expect(201);
    const over = await save(a.token, 'One too many').expect(409);
    expect(over.body.error.code).toBe('LIMIT_REACHED');
  });
});
