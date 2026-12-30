import { randomUUID } from 'node:crypto';
import { BoardDetail, BoardInviteLink, BoardLinkView } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { publishedLibraryDesign } from './library-design';
import { bearer } from './member';

/**
 * PT-05 FR-6 "Anyone with the link views": a board read from its link without signing in, against
 * the real database. What is private on the board never reaches the answer.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let owner: { token: string; userId: string };
let photos: { id: string; images: { id: string }[] };

const BOARDS = '/api/v1/boards';
const set = (key: string, value: object) => h.db.sql`
  INSERT INTO settings (key, value) VALUES (${key}, ${JSON.stringify(value)}::jsonb)
  ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
const overrides = (o: Record<string, boolean>) => set('features.flags', { overrides: o });
const ON = { collections: true, mvx_board_collab: true, mvx_board_link_view: true, studio: true };

const call = (m: 'get' | 'post' | 'put' | 'delete', path: string) =>
  request(k.server())[m](`${BOARDS}${path}`).set(bearer(owner.token));
const read = (token: string) => request(k.server()).get(`/api/v1/shared/board/${token}`);
async function board(name: string) {
  const res = await call('post', '').set('Idempotency-Key', randomUUID()).send({ name });
  return BoardDetail.parse(res.body).id;
}
const add = (id: string, body: object) =>
  call('post', `/${id}/items`).set('Idempotency-Key', randomUUID()).send(body).expect(201);
const link = async (id: string) =>
  BoardInviteLink.parse((await call('post', `/${id}/invite-link`).expect(200)).body).token;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  k = conversationKit(h, '9873');
  owner = await k.homeowner('Priya Mehta', 'homeowner');
  const pro = await k.verifiedPro('Meera Shah');
  photos = await k.kit.published(pro.token, 1, 'Quiet bedroom');
});
afterAll(async () => {
  await overrides({});
  await h?.close();
});
beforeEach(async () => {
  await h.valkey.flushdb();
  await overrides(ON);
});

describe('a board opened from its link (PT-05 FR-6)', () => {
  it('shows the board to anyone, with labels and credits, and nothing private', async () => {
    const b = await board('Our flat');
    await add(b, { kind: 'idea', portfolio_image_id: photos.images[0]!.id });
    await add(b, { kind: 'note', note_text: 'Warm lamp' });
    await add(b, {
      kind: 'library_design',
      design_id: await publishedLibraryDesign(h, 'Pale kitchen', 'kitchen'),
    });
    await h.db.sql`UPDATE board_items SET item_note = 'My budget is 9 lakh'
                    WHERE board_id = ${b} AND kind = 'idea'`;
    const res = await read(await link(b)).expect(200);
    expect(res.headers['cache-control']).toBe('private, no-store');
    const got = BoardLinkView.parse(res.body);
    expect(got.name).toBe('Our flat');
    expect(got.items.map((i) => i.kind)).toEqual(['picture', 'note', 'picture']);
    expect(got.items[0]).toMatchObject({ by: 'Meera Shah', image: expect.anything() as unknown });
    expect(got.items[1]!.note).toBe('Warm lamp');
    expect(got.items[2]).toMatchObject({
      title: 'Pale kitchen',
      credit: { text: 'Photo for Tatva (test image)' },
    });
    // Nobody's name or id, no note about an item.
    const all = JSON.stringify(res.body);
    for (const hidden of ['Priya', owner.userId, b, '9 lakh']) expect(all).not.toContain(hidden);
  });

  it('a stopped, replaced, expired, unknown or badly shaped link is the same 404', async () => {
    const b = await board('Ends');
    const first = await link(b);
    const second = await link(b);
    await read(first).expect(404);
    await read(second).expect(200);
    await call('delete', `/${b}/invite-link`).expect(200);
    const stopped = await read(second).expect(404);
    expect((stopped.body as { error: { code: string } }).error.code).toBe('BOARD_NOT_FOUND');
    const third = await link(b);
    await call('put', `/${b}/privacy`).send({ privacy: 'private' }).expect(200);
    await read(third).expect(404);
    const fourth = await link(b);
    await read(fourth).expect(200);
    await h.db.sql`UPDATE board_invite_links SET created_at = now() - interval '8 days',
                     expires_at = now() - interval '1 day' WHERE board_id = ${b} AND revoked_at IS NULL`;
    await read(fourth).expect(404);
    await read('x'.repeat(43)).expect(404);
    await read('short').expect(404);
  });

  it('a held board, a deleted board and a closed account are 404 too', async () => {
    const held = await board('Held');
    const t = await link(held);
    await h.db.sql`
      INSERT INTO removal_requests (target_kind, target_id, kind, reference, received_at, due_at,
                                    rights_held_at, rights_hold_snapshot)
      VALUES ('board', ${held}, 'rights_holder', 'x', now(), now() + interval '1 day', now(),
              '{}'::jsonb)`;
    await read(t).expect(404);
    const gone = await board('Gone');
    const g = await link(gone);
    await h.db.sql`UPDATE boards SET deleted_at = now() WHERE id = ${gone}`;
    await read(g).expect(404);
    const left = await link(await board('Left'));
    await h.db
      .sql`UPDATE users SET status = 'suspended', suspended_at = now(), suspension_reason_code = 'other' WHERE id = ${owner.userId}`;
    await read(left).expect(404);
    await h.db
      .sql`UPDATE users SET status = 'active', suspended_at = NULL, suspension_reason_code = NULL WHERE id = ${owner.userId}`;
    await read(left).expect(200);
  });

  it('answers nothing while either switch is off', async () => {
    const t = await link(await board('Off'));
    await overrides({ ...ON, mvx_board_link_view: false });
    await read(t).expect(404);
    await overrides({ ...ON, mvx_board_collab: false });
    await read(t).expect(404);
  });
});
