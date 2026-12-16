import { setTimeout as wait } from 'node:timers/promises';
import {
  DiscoveryRevision,
  ProfessionalExtrasSelf,
  ProfessionalPhotoChecks,
  type WaitingPhotoKind,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { REVISION_MEMO_MS } from '../src/modules/discovery/revision.service';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { errorOf, portfolioKit, statusWithBody } from './portfolio';
import { ADMIN_ORIGIN, staffSession } from './staff-session';

/**
 * A profile photo or logo that staff approve long after the app was closed (0202, TATVA-DOCS/51 F4),
 * the notices that go with a decision, and which photos are waiting.
 */
let h: Harness;
let kit: ReturnType<typeof portfolioKit>;
let ops: string;
const server = () => h.app.getHttpServer();
const ME = '/api/v1/professionals/me';

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 14 });
  kit = portfolioKit(h, '97792');
  await h.db.sql`UPDATE settings SET value = jsonb_set(value, '{per_ip_hour}', '1000')
    WHERE key = 'auth.otp'`;
  ops = await staffSession(h, 'ops-photos@tatva.test', 'ops');
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  const keys = await h.valkey.keys('rl:*');
  if (keys.length) await h.valkey.del(...keys);
});

type Moderation = 'approved' | 'pending' | 'flagged' | 'removed';
async function picture(token: string, moderation: Moderation = 'pending') {
  const id = await kit.files.uploaded(token, 'cover');
  await kit.files.processed(id, moderation);
  return id;
}
const keepRaw = (token: string, kind: WaitingPhotoKind, fileId: string | null) =>
  request(server()).put(`${ME}/photo-checks/${kind}`).set(bearer(token)).send({ file_id: fileId });
const keep = async (token: string, kind: WaitingPhotoKind, fileId: string | null) =>
  ProfessionalPhotoChecks.parse(
    (await keepRaw(token, kind, fileId).expect(statusWithBody(200))).body,
  );
const checks = async (token: string) =>
  ProfessionalPhotoChecks.parse(
    (await request(server()).get(`${ME}/photo-checks`).set(bearer(token)).expect(200)).body,
  );
const logoOf = async (token: string) =>
  ProfessionalExtrasSelf.parse(
    (await request(server()).get(`${ME}/extras`).set(bearer(token)).expect(200)).body,
  ).logo;
const decide = (id: string, decision: 'approve' | 'remove') =>
  request(server())
    .post(`/api/v1/admin/files/${id}/moderation`)
    .set('Cookie', ops)
    .set('Origin', ADMIN_ORIGIN)
    .set('X-Action-Reason', encodeURIComponent('Looked at the picture'))
    .send({ decision })
    .expect(statusWithBody(200));
const notices = async (userId: string) =>
  (await h.db.sql`SELECT title, body, deep_link, event_group::text AS grp FROM notifications
    WHERE user_id = ${userId} AND event_code = 'NTF-69' ORDER BY created_at`) as unknown as {
    title: string;
    body: string;
    deep_link: string;
    grp: string;
  }[];
const deleted = async (fileId: string) => {
  const [row] = await h.db.sql<{ gone: boolean }[]>`
    SELECT deleted_at IS NOT NULL AS gone FROM files WHERE id = ${fileId}`;
  return row!.gone;
};
async function revision() {
  await wait(REVISION_MEMO_MS + 50);
  return DiscoveryRevision.parse(
    (await request(server()).get('/api/v1/discovery/revision').expect(200)).body,
  ).revision;
}

describe('a picture that waits for staff', () => {
  it('goes on the profile when staff approve it, with nothing more from the app', async () => {
    const pro = await kit.professional('Waiting Owner');
    const photo = await picture(pro.token);
    const logo = await picture(pro.token);
    expect((await keep(pro.token, 'profile_photo', photo)).profile_photo).toEqual({
      file_id: photo,
    });
    expect((await keep(pro.token, 'logo', logo)).logo).toEqual({ file_id: logo });
    expect((await kit.self(pro.token)).cover_file_id).toBeNull();
    expect(await logoOf(pro.token)).toBeNull();

    await decide(photo, 'approve');
    expect((await kit.self(pro.token)).cover_file_id).toBe(photo);
    expect(await checks(pro.token)).toMatchObject({
      profile_photo: null,
      logo: { file_id: logo },
    });
    await decide(logo, 'approve');
    expect((await logoOf(pro.token))?.file_id).toBe(logo);
    expect((await checks(pro.token)).logo).toBeNull();

    expect(await notices(pro.userId)).toEqual([
      {
        title: 'Your profile photo is approved',
        body: 'It is on your profile now.',
        deep_link: '/pro/profile',
        grp: 'verification',
      },
      {
        title: 'Your logo is approved',
        body: 'It is on your profile now.',
        deep_link: '/pro/profile',
        grp: 'verification',
      },
    ]);
  });

  it('replaces the earlier picture, deletes it and moves the marketplace revision', async () => {
    const pro = await kit.professional('Replace Owner');
    await h.db.sql`UPDATE professionals SET verification_status = 'verified', verified_at = now()
      WHERE user_id = ${pro.userId}`;
    const first = await picture(pro.token, 'approved');
    await keep(pro.token, 'profile_photo', first);
    expect((await kit.self(pro.token)).cover_file_id).toBe(first);
    const second = await picture(pro.token);
    await keep(pro.token, 'profile_photo', second);
    // The earlier one stays until the decision.
    expect((await kit.self(pro.token)).cover_file_id).toBe(first);
    const before = await revision();
    await decide(second, 'approve');
    expect((await kit.self(pro.token)).cover_file_id).toBe(second);
    expect(await deleted(first)).toBe(true);
    expect(await deleted(second)).toBe(false);
    expect(await revision()).not.toBe(before);
  });

  it('refused: the profile keeps what it had and the owner is told, without the staff reason', async () => {
    const pro = await kit.professional('Refused Owner');
    const first = await picture(pro.token, 'approved');
    await keep(pro.token, 'logo', first);
    const second = await picture(pro.token);
    await keep(pro.token, 'logo', second);
    await decide(second, 'remove');
    expect((await logoOf(pro.token))?.file_id).toBe(first);
    expect((await checks(pro.token)).logo).toBeNull();
    const rows = await notices(pro.userId);
    expect(rows).toEqual([
      {
        title: 'We could not approve your logo',
        body: 'Your earlier one stays on your profile. Choose another picture to replace it.',
        deep_link: '/pro/profile',
        grp: 'verification',
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain('Looked at');
  });

  it('is used at once when the approval came first', async () => {
    const pro = await kit.professional('Late App');
    const photo = await picture(pro.token);
    await decide(photo, 'approve');
    expect((await keep(pro.token, 'profile_photo', photo)).profile_photo).toBeNull();
    expect((await kit.self(pro.token)).cover_file_id).toBe(photo);
    // The app sends it again after the approval: nothing changes.
    await keep(pro.token, 'profile_photo', photo);
    expect((await kit.self(pro.token)).cover_file_id).toBe(photo);
    expect(await deleted(photo)).toBe(false);
  });

  it('can be named while the app is still confirming the upload', async () => {
    const pro = await kit.professional('Quick App');
    const photo = await picture(pro.token);
    // What the app does: `checking` starts before `POST /files/{id}/complete` has answered.
    await h.db.sql`UPDATE files SET upload_completed_at = NULL, scan_status = 'pending'
      WHERE id = ${photo}`;
    expect((await keep(pro.token, 'profile_photo', photo)).profile_photo).toBeNull();
    await h.db.sql`UPDATE files SET upload_completed_at = now(), scan_status = 'clean'
      WHERE id = ${photo}`;
    expect((await checks(pro.token)).profile_photo).toEqual({ file_id: photo });
    await decide(photo, 'approve');
    expect((await kit.self(pro.token)).cover_file_id).toBe(photo);
  });

  it('a second choice takes the place of the first, and deleting the picture forgets it', async () => {
    const pro = await kit.professional('Second Choice');
    const first = await picture(pro.token);
    const second = await picture(pro.token);
    await keep(pro.token, 'logo', first);
    await keep(pro.token, 'logo', second);
    expect(await deleted(first)).toBe(true);
    await request(server()).delete(`/api/v1/files/${second}`).set(bearer(pro.token)).expect(204);
    expect((await checks(pro.token)).logo).toBeNull();
    const [row] = await h.db.sql`SELECT waiting_logo_file_id FROM professionals
      WHERE user_id = ${pro.userId}`;
    expect(row!.waiting_logo_file_id).toBeNull();
  });

  it('a choice or a removal made since is not undone by a late approval', async () => {
    const pro = await kit.professional('Changed Mind');
    const old = await picture(pro.token, 'approved');
    await keep(pro.token, 'profile_photo', old);
    const late = await picture(pro.token);
    await keep(pro.token, 'profile_photo', late);
    await request(server())
      .patch(ME)
      .set(bearer(pro.token))
      .send({ cover_file_id: null })
      .expect(statusWithBody(200));
    expect(await checks(pro.token)).toMatchObject({ profile_photo: null });
    // Deleted with the removal, so staff no longer have it to approve.
    expect(await deleted(late)).toBe(true);

    const logo = await picture(pro.token);
    await keep(pro.token, 'logo', logo);
    const chosen = await picture(pro.token, 'approved');
    await request(server())
      .put(`${ME}/logo`)
      .set(bearer(pro.token))
      .send({ file_id: chosen })
      .expect(statusWithBody(200));
    expect((await checks(pro.token)).logo).toBeNull();
    expect(await deleted(logo)).toBe(true);
    expect((await logoOf(pro.token))?.file_id).toBe(chosen);
  });

  it('cannot be deleted once it is on the profile', async () => {
    const pro = await kit.professional('Shown Now');
    const photo = await picture(pro.token);
    await keep(pro.token, 'profile_photo', photo);
    await decide(photo, 'approve');
    const res = await request(server()).delete(`/api/v1/files/${photo}`).set(bearer(pro.token));
    expect(errorOf(res.body).code).toBe('FILE_IN_USE');
    expect(await deleted(photo)).toBe(false);
  });

  it('must be an own, undecided picture, and only one of the two', async () => {
    const pro = await kit.professional('Own Only');
    const other = await kit.professional('Someone Else');
    const theirs = await picture(other.token);
    expect(errorOf((await keepRaw(pro.token, 'logo', theirs).expect(400)).body).details).toEqual({
      fields: [{ path: 'file_id', rule: 'not_own_cover_file' }],
    });
    const refused = await picture(pro.token, 'removed');
    expect(errorOf((await keepRaw(pro.token, 'logo', refused).expect(422)).body).code).toBe(
      'FILE_NOT_READY',
    );
    const mine = await picture(pro.token);
    await keep(pro.token, 'logo', mine);
    await keepRaw(pro.token, 'profile_photo', mine).expect(400);
    await keepRaw(pro.token, 'banner' as WaitingPhotoKind, mine).expect(400);
  });
});

describe('project photos', () => {
  it('are counted as waiting, then as ready, and the owner hears once when all are decided', async () => {
    const pro = await kit.professional('Photos Owner');
    const p = await kit.project(pro.token, { title: 'Pooja room', rights_confirmed: true });
    const photos = [];
    for (let i = 0; i < 3; i += 1) photos.push(await kit.photo(pro.token, p.id, 'pending'));
    expect((await checks(pro.token)).project_photos).toEqual({ ready: 0, waiting: 3, needed: 3 });
    await decide(photos[0]!.file_id, 'approve');
    await decide(photos[1]!.file_id, 'approve');
    expect((await checks(pro.token)).project_photos).toEqual({ ready: 2, waiting: 1, needed: 3 });
    expect(await notices(pro.userId)).toHaveLength(0);
    // The last decision is a refusal: the approved ones are still worth telling.
    await decide(photos[2]!.file_id, 'remove');
    expect(await notices(pro.userId)).toEqual([
      {
        title: 'Your photos in "Pooja room" are approved',
        body: 'Publish the project to show it on your profile.',
        deep_link: `/pro/portfolio/${p.id}`,
        grp: 'verification',
      },
    ]);
    expect((await checks(pro.token)).project_photos).toEqual({ ready: 2, waiting: 0, needed: 3 });
  });

  it('say nothing when every one is refused', async () => {
    const pro = await kit.professional('None Approved');
    const p = await kit.project(pro.token, { title: 'Balcony' });
    const only = await kit.photo(pro.token, p.id, 'pending');
    await decide(only.file_id, 'remove');
    expect(await notices(pro.userId)).toHaveLength(0);
  });
});
