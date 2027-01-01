import {
  HomeProjectDetail,
  HomeRoomList,
  HomeRoomRead,
  HomeRoomSaved,
  PlanDetail,
  type room,
} from '@tatva/contracts';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { changedRoom, firstRoom, standInRooms, type StandIn } from './stand-in-rooms';

/** A member's own room on a real database, with a stand-in for the room service. */
type Project = room.Project;
type Person = { token: string; userId: string };
let h: Harness;
let engine: StandIn;
let me: Person;
let other: Person;
let one: Project;
let two: Project;

const send = (
  p: Person,
  method: 'get' | 'put' | 'delete' | 'post',
  path: string,
  body?: object,
) => {
  const r = request(h.app.getHttpServer())[method](`/api/v1${path}`).set(bearer(p.token));
  return body === undefined ? r : r.send(body);
};
const put = (p: Project, revision: number | null, by = me, more: object = {}) =>
  send(by, 'put', `/home-rooms/${p.id}`, { project: p, revision, ...more });
const keep = async (p: Project, revision: number | null) =>
  HomeRoomSaved.parse((await put(p, revision).expect(200)).body);
const copy = (p: Project): Project => ({ ...structuredClone(p), id: randomUUID() });
const rule = (body: unknown) =>
  (body as { error: { details: { issues: { path: string; rule: string }[] } } }).error.details
    .issues[0];
beforeAll(async () => {
  engine = await standInRooms();
  h = await createHarness({ valkeyDb: 8 });
  for (const f of ['plan_studio', 'lab_room_page'])
    await h.db
      .sql`UPDATE settings SET value = '{"enabled":true}'::jsonb WHERE key = ${`features.${f}`}`;
  const k = conversationKit(h, '9764');
  me = await k.homeowner('Room Person', 'homeowner');
  other = await k.homeowner('Other Person', 'homeowner');
  one = firstRoom();
  one.turns = [
    { n: 1, from: 'customer', text: 'I need a bed and a wardrobe. Call me on 98765 43210.' },
  ];
  two = { ...changedRoom(), id: one.id, turns: one.turns };
  expect([one.versions.length, two.versions.length]).toEqual([1, 2]);
});
afterAll(async () => {
  await h.close();
  engine.close();
});

describe('a room kept in the member\u2019s project', () => {
  it('is not there until its switch is on, and never for a guest', async () => {
    await put(one, null).expect(404);
    await h.db
      .sql`UPDATE settings SET value = '{"enabled":true}'::jsonb WHERE key = 'features.lab_room_save'`;
    await request(h.app.getHttpServer())
      .put(`/api/v1/home-rooms/${one.id}`)
      .send({ project: one, revision: null })
      .expect(401);
  });

  it('is kept with an ordinary plan, opens the same, and grows with each change', async () => {
    const first = await keep(one, null);
    expect(first.revision).toBe(1);
    const project = HomeProjectDetail.parse(
      (await send(me, 'get', `/home-projects/${first.project_id}`).expect(200)).body,
    );
    expect(project.plans.map((p) => [p.id, p.current_version])).toEqual([[first.plan_id, 1]]);

    // The same save sent twice, as after a lost answer, changes nothing.
    expect(await keep(one, null)).toEqual(first);

    const before = engine.asked;
    const second = await keep(two, 1);
    expect(engine.asked).toBe(before + 1);
    expect(second).toMatchObject({ plan_id: first.plan_id, revision: 2 });
    const plan = PlanDetail.parse(
      (await send(me, 'get', `/plans/${first.plan_id}`).expect(200)).body,
    );
    expect(plan.current_version).toBe(2);
    expect(plan.scene.cabinet_runs?.[0]?.length_mm).toBe(
      two.versions[1]!.scene.cabinet_runs?.[0]?.length_mm,
    );

    const read = HomeRoomRead.parse(
      (await send(me, 'get', `/home-rooms/${one.id}`).expect(200)).body,
    );
    const back = read.project as unknown as Project;
    expect(back.versions).toEqual(JSON.parse(JSON.stringify(two.versions)));
    expect([back.current, read.revision, read.plan_edited]).toEqual([2, 2, false]);
    // It is worked on from there as if it had never left the browser.
    const next = { ...back, current: 1 };
    expect((await keep(next, 2)).revision).toBe(3);

    const list = await send(me, 'get', `/home-rooms?project_id=${first.project_id}`).expect(200);
    expect(HomeRoomList.parse(list.body).data).toMatchObject([{ id: one.id, version: 1 }]);
  });

  it('keeps no phone number', async () => {
    const rows = await h.db.sql`
      SELECT 1 FROM home_rooms r JOIN home_room_versions v ON v.room_id = r.id
       WHERE r.body::text LIKE '%98765 43210%' OR v.body::text LIKE '%98765 43210%'`;
    expect(rows).toHaveLength(0);
  });

  it('is found by nobody else', async () => {
    await send(other, 'get', `/home-rooms/${one.id}`).expect(404);
    await put(two, 3, other).expect(404);
    const { project_id } = HomeRoomRead.parse(
      (await send(me, 'get', `/home-rooms/${one.id}`).expect(200)).body,
    );
    const list = await send(other, 'get', `/home-rooms?project_id=${project_id}`).expect(200);
    expect(HomeRoomList.parse(list.body).data).toEqual([]);
    // Nor can it be put into another person's project.
    await put(copy(one), null, other, { project_id }).expect(404);
  });

  it('refuses an old copy, a changed or missing design, and a made-up price', async () => {
    const p = copy(two);
    await keep(p, null);
    await put(p, 7).expect(409);

    const dearer = structuredClone(p);
    dearer.versions[0]!.estimate.total_paise += 100;
    expect(rule((await put(dearer, 1).expect(400)).body)?.rule).toBe('changed');
    const short = { ...structuredClone(p), versions: [p.versions[1]!] };
    expect(rule((await put(short, 1).expect(400)).body)?.rule).toBe('missing');

    const cheap = copy(one);
    cheap.versions[0]!.estimate.total_paise = 100;
    expect(rule((await put(cheap, null).expect(400)).body)?.rule).toBe('price');
    await send(me, 'get', `/home-rooms/${cheap.id}`).expect(404);
  });

  it('keeps nothing when the engine cannot check it', async () => {
    const p = copy(one);
    engine.away = true;
    await put(p, null).expect(503);
    engine.away = false;
    await send(me, 'get', `/home-rooms/${p.id}`).expect(404);
    await keep(p, null);
  });

  it('tells of an edit made in the Plan Studio, and goes when its plan is deleted', async () => {
    const p = copy(one);
    const { plan_id } = await keep(p, null);
    const plan = PlanDetail.parse((await send(me, 'get', `/plans/${plan_id}`).expect(200)).body);
    await send(me, 'put', `/plans/${plan_id}`, { base_version: 1, scene: plan.scene }).expect(200);
    const read = await send(me, 'get', `/home-rooms/${p.id}`).expect(200);
    expect(HomeRoomRead.parse(read.body).plan_edited).toBe(true);

    await send(me, 'delete', `/plans/${plan_id}`).expect(204);
    await send(me, 'get', `/home-rooms/${p.id}`).expect(404);
    await put(p, 1).expect(404);
    await put(p, null).expect(404);
  });

  it('is written once: the database refuses to change a kept design', async () => {
    await expect(h.db.sql`UPDATE home_room_versions SET total_paise = 1`).rejects.toThrow(
      /home_room_versions_frozen/,
    );
  });
});
