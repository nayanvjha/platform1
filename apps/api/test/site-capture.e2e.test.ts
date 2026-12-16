import { randomUUID } from 'node:crypto';
import { PlanDetail, SiteCaptureList, SiteCaptureRoom, type PlanScene } from '@tatva/contracts';
import { applyPlanCommands, createBlankPlan } from '@tatva/design';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit, errorOf } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * Design parity P2.10 (screens 106 to 111): site capture over a plan's own rooms. 404 while
 * `features.plan_site_visit` is off (the legal gate stays off by default); members read, owners and
 * editors write; the state is the server's (D-TB-03); photos are the writer's own `site_photo`
 * files; the plan itself never changes. CI-verified only (Docker is not available locally).
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let owner: { token: string; userId: string };
let editor: { token: string; userId: string };
let viewer: { token: string; userId: string };
let stranger: { token: string; userId: string };
const server = () => k.server();
const setSwitch = (key: string, value: object) =>
  h.db.sql`UPDATE settings SET value = value || ${JSON.stringify(value)}::jsonb WHERE key = ${key}`;
const as = (t: string) => ({
  get: (p: string) => request(server()).get(`/api/v1${p}`).set(bearer(t)),
  post: (p: string, b: object) => request(server()).post(`/api/v1${p}`).set(bearer(t)).send(b),
  put: (p: string, b: object) => request(server()).put(`/api/v1${p}`).set(bearer(t)).send(b),
});

function flat(): PlanScene {
  return applyPlanCommands(createBlankPlan('Rao residence'), [
    {
      type: 'add_rect_room',
      x_mm: 0,
      y_mm: 0,
      w_mm: 4_200,
      h_mm: 3_600,
      name: 'Living room',
      room_type: 'living',
    },
    {
      type: 'add_rect_room',
      x_mm: 4_200,
      y_mm: 0,
      w_mm: 3_200,
      h_mm: 2_400,
      name: 'Kitchen',
      room_type: 'kitchen',
    },
  ]);
}

async function plan(): Promise<{ id: string; rooms: string[] }> {
  const p = PlanDetail.parse(
    (await as(owner.token).post('/plans', { scene: flat() }).expect(201)).body,
  );
  await h.db.sql`INSERT INTO plan_members (plan_id, user_id, role, status, invited_by)
                 VALUES (${p.id}, ${editor.userId}, 'editor', 'active', ${owner.userId}),
                        (${p.id}, ${viewer.userId}, 'viewer', 'active', ${owner.userId})`;
  return { id: p.id, rooms: p.scene.rooms.map((r) => r.id) };
}

async function photo(ownerId: string, purpose = 'site_photo'): Promise<string> {
  const [f] = await h.db.sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, upload_completed_at, exif_stripped)
    VALUES (${ownerId}, ${purpose}::file_purpose, ${`incoming/${randomUUID()}`}, 'image/jpeg', 10, now(), true)
    RETURNING id`;
  return f!.id;
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  k = conversationKit(h, '9921');
  await setSwitch('features.plan_studio', { enabled: true });
  owner = await k.homeowner('Ananya Rao', 'homeowner');
  editor = await k.homeowner('Kabir Shah', 'homeowner');
  viewer = await k.homeowner('Meera Iyer', 'homeowner');
  stranger = await k.homeowner('Ravi Kumar', 'homeowner');
});
afterAll(async () => {
  await setSwitch('features.plan_site_visit', { enabled: false });
  await h?.close();
});

describe('site capture (P2.10)', () => {
  it('is off by default: every route answers 404 until the switch is on', async () => {
    const [row] = await h.db.sql<{ value: { enabled: boolean } }[]>`
      SELECT value FROM settings WHERE key = 'features.plan_site_visit'`;
    expect(row!.value.enabled).toBe(false);
    const p = await plan();
    const room = p.rooms[0]!;
    await as(owner.token).get(`/plans/${p.id}/site-capture`).expect(404);
    await as(owner.token).get(`/plans/${p.id}/site-capture/rooms/${room}`).expect(404);
    await as(owner.token)
      .post(`/plans/${p.id}/site-capture/rooms/${room}/measurements`, {
        kind: 'length',
        value_mm: 4_200,
        method: 'tape',
        on_site_confirmed: true,
      })
      .expect(404);
    await as(owner.token)
      .put(`/plans/${p.id}/site-capture/rooms/${room}/note`, { note: 'x' })
      .expect(404);
  });

  it('lists the plan rooms; measurements give a size with the server-computed state', async () => {
    await setSwitch('features.plan_site_visit', { enabled: true });
    const p = await plan();
    const [living, kitchen] = p.rooms as [string, string];
    const empty = SiteCaptureList.parse(
      (await as(owner.token).get(`/plans/${p.id}/site-capture`).expect(200)).body,
    );
    expect(empty.my_role).toBe('owner');
    expect(empty.owner_first_name).toBe('Ananya');
    expect(empty.rooms.map((r) => r.name)).toEqual(['Living room', 'Kitchen']);
    expect(empty.rooms[0]).toMatchObject({ photo_count: 0, cover: null, size_state: null });

    const base = `/plans/${p.id}/site-capture/rooms/${living}/measurements`;
    await as(owner.token)
      .post(base, { kind: 'length', value_mm: 4_200, method: 'tape', on_site_confirmed: true })
      .expect(201);
    const afterWidth = SiteCaptureRoom.parse(
      (
        await as(owner.token)
          .post(base, { kind: 'width', value_mm: 3_600, method: 'laser', on_site_confirmed: false })
          .expect(201)
      ).body,
    );
    expect(afterWidth.measurements.map((m) => [m.kind, m.state, m.measured_by])).toEqual([
      ['length', 'site_verified', 'Ananya'],
      ['width', 'estimated', 'Ananya'],
    ]);
    // A new width replaces the old one.
    await as(editor.token)
      .post(base, { kind: 'width', value_mm: 3_610, method: 'laser', on_site_confirmed: true })
      .expect(201);
    await as(editor.token)
      .post(base, {
        kind: 'wall',
        label: 'North wall',
        value_mm: 4_200,
        method: 'assumed',
        on_site_confirmed: true,
        note: 'Behind the cupboard',
      })
      .expect(201);
    const list = SiteCaptureList.parse(
      (await as(owner.token).get(`/plans/${p.id}/site-capture`).expect(200)).body,
    );
    expect(list.rooms.find((r) => r.room_id === living)).toMatchObject({
      length_mm: 4_200,
      width_mm: 3_610,
      size_state: 'site_verified',
    });
    expect(list.rooms.find((r) => r.room_id === kitchen)?.size_state).toBeNull();
    const room = SiteCaptureRoom.parse(
      (await as(viewer.token).get(`/plans/${p.id}/site-capture/rooms/${living}`).expect(200)).body,
    );
    expect(room.my_role).toBe('viewer');
    expect(room.measurements.map((m) => [m.kind, m.value_mm, m.state, m.measured_by])).toEqual([
      ['length', 4_200, 'site_verified', 'Ananya'],
      ['width', 3_610, 'site_verified', 'Kabir'],
      ['wall', 4_200, 'estimated', 'Kabir'],
    ]);

    // The plan itself is unchanged: still version 1.
    const detail = PlanDetail.parse((await as(owner.token).get(`/plans/${p.id}`).expect(200)).body);
    expect(detail.current_version).toBe(1);
  });

  it('refuses a client-set state, an unknown room, a viewer and a stranger', async () => {
    const p = await plan();
    const room = p.rooms[0]!;
    const path = `/plans/${p.id}/site-capture/rooms/${room}/measurements`;
    const body = { kind: 'length', value_mm: 4_000, method: 'tape', on_site_confirmed: true };
    await as(owner.token)
      .post(path, { ...body, state: 'site_verified' })
      .expect(400);
    await as(owner.token)
      .post(`/plans/${p.id}/site-capture/rooms/not-a-room/measurements`, body)
      .expect(404);
    await as(owner.token)
      .post(`/plans/${p.id}/site-capture/rooms/BAD%20ID/measurements`, body)
      .expect(404);
    await as(viewer.token).post(path, body).expect(404);
    await as(viewer.token)
      .put(`/plans/${p.id}/site-capture/rooms/${room}/note`, { note: 'x' })
      .expect(404);
    await as(stranger.token).get(`/plans/${p.id}/site-capture`).expect(404);
  });

  it('lets the people who write the plan upload a site photo, and nobody else', async () => {
    await plan();
    const file = {
      purpose: 'site_photo',
      mime: 'image/jpeg',
      size_bytes: 1_000,
      sha256: 'a'.repeat(64),
    };
    // Homeowners: the plan's owner and its editor have a room to photograph; a viewer does not.
    await as(owner.token).post('/files', file).expect(201);
    await as(editor.token).post('/files', file).expect(201);
    for (const who of [viewer, stranger]) {
      const res = await as(who.token).post('/files', file).expect(403);
      expect(errorOf(res.body).code).toBe('FILE_PURPOSE_NOT_ALLOWED');
    }
  });

  it('takes only the writer’s own finished site_photo files, and keeps a note', async () => {
    const p = await plan();
    const room = p.rooms[0]!;
    const path = `/plans/${p.id}/site-capture/rooms/${room}/photos`;
    const notMine = await photo(editor.userId);
    const res = await as(owner.token).post(path, { file_id: notMine });
    expect(res.status).toBe(422);
    expect(errorOf(res.body).code).toBe('PLAN_SITE_MEASUREMENT_INVALID');
    const wrongPurpose = await photo(owner.userId, 'ai_input');
    await as(owner.token).post(path, { file_id: wrongPurpose }).expect(422);
    const mine = await photo(owner.userId);
    const after = SiteCaptureRoom.parse(
      (await as(owner.token).post(path, { file_id: mine }).expect(201)).body,
    );
    expect(after.photos.map((x) => x.file_id)).toEqual([mine]);
    // Adding the same photo twice changes nothing.
    await as(owner.token).post(path, { file_id: mine }).expect(201);
    const list = SiteCaptureList.parse(
      (await as(viewer.token).get(`/plans/${p.id}/site-capture`).expect(200)).body,
    );
    expect(list.rooms[0]!.photo_count).toBe(1);

    const notePath = `/plans/${p.id}/site-capture/rooms/${room}/note`;
    const noted = SiteCaptureRoom.parse(
      (await as(editor.token).put(notePath, { note: 'Skirting is loose' }).expect(200)).body,
    );
    expect(noted.note).toBe('Skirting is loose');
    const cleared = SiteCaptureRoom.parse(
      (await as(owner.token).put(notePath, { note: '' }).expect(200)).body,
    );
    expect(cleared.note).toBeNull();
  });
});
