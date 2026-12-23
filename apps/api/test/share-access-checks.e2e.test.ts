import { randomUUID } from 'node:crypto';
import { MessageList } from '@tatva/contracts';
import { createBlankPlan, DEFAULT_BRIEF } from '@tatva/design';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CONV, conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/** Share access checks: every read through a conversation share applies the same pair rule. */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let ho: { token: string; userId: string };
let pro: { token: string; userId: string; proId: string };
let conversationId: string;
let boardId: string;
let planId: string;
let coverId: string;
/** Read name to path. */
const reads: Record<string, string> = {};

const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const post = async (path: string, body: object, status = 201) =>
  (
    await request(k.server())
      .post(`/api/v1${path}`)
      .set(bearer(ho.token))
      .set('Idempotency-Key', randomUUID())
      .send(body)
      .expect(status)
  ).body as { id: string };
const statuses = async (token: string) => {
  const out: Record<string, number> = {};
  for (const [name, path] of Object.entries(reads))
    out[name] = (await request(k.server()).get(`/api/v1${path}`).set(bearer(token))).status;
  return out;
};
const every = (status: number) =>
  Object.fromEntries(Object.keys(reads).map((name) => [name, status]));
const cards = async (token: string) => {
  const list = MessageList.parse(
    (
      await request(k.server())
        .get(`${CONV}/${conversationId}/messages`)
        .set(bearer(token))
        .set('x-tatva-message-kinds', 'plan')
        .expect(200)
    ).body,
  );
  const board = list.data.find((m) => m.card?.board_id === boardId)!.card!;
  const plan = list.data.find((m) => m.plan?.plan_id === planId)!.plan!;
  return {
    board: { state: board.state, title: board.title, cover: board.cover !== null },
    plan: { shared: plan.shared, current_version: plan.current_version },
  };
};
const file = async (purpose: 'ai_input' | 'ai_output' | 'board_cover') => {
  const key = `files/${randomUUID()}`;
  const variants = { original: `${key}/o.jpg`, display: `${key}/d.jpg`, thumb: `${key}/t.jpg` };
  const [row] = await h.db.sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, visibility, storage_key, mime, size_bytes, scan_status,
                       exif_stripped, moderation_status, variants, source_kind)
    VALUES (${ho.userId}, ${purpose === 'board_cover' ? 'ai_input' : purpose}, 'private', ${key},
            'image/jpeg', 10, 'clean', true, 'approved', ${JSON.stringify(variants)}::jsonb,
            ${purpose === 'ai_output' ? 'ai_output' : 'user_upload'})
    RETURNING id`;
  return row!.id;
};

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  k = conversationKit(h, '9437');
  ho = await k.homeowner('Ananya Rao', 'homeowner');
  pro = await k.verifiedPro('Meera Nair');
  await h.valkey.flushdb();
  for (const f of ['plan_studio', 'project_spine', 'boards', 'enquiry_project_share'])
    await setting(`features.${f}`, { enabled: true });
  await setting('features.ai', { enabled: true });
  await setting('features.flags', { overrides: {} });
  await setting('ai.capabilities', {
    room_analysis: true,
    design_brief: false,
    room_redesign: true,
    moodboard: false,
  });

  const project = (await post('/home-projects', { name: 'Rao residence' })).id;
  await h.db.sql`UPDATE home_projects SET brief = ${JSON.stringify(DEFAULT_BRIEF)}::jsonb
                  WHERE id = ${project}`;
  const ticked = (await post('/boards', { name: 'Kitchen' })).id;
  await post(`/home-projects/${project}/assets`, { kind: 'board', board_id: ticked });
  boardId = (await post('/boards', { name: 'Warm neutrals' })).id;
  planId = (await post('/plans', { scene: createBlankPlan('Ground floor'), project_id: project }))
    .id;

  const started = await request(k.server())
    .post(CONV)
    .set(bearer(ho.token))
    .set('Idempotency-Key', randomUUID())
    .set('x-tatva-message-kinds', 'project_share')
    .send({
      ...k.enquiryBody(pro.proId),
      project_share: { project_id: project, brief: true, board_ids: [ticked], plan_ids: [planId] },
    })
    .expect(201);
  conversationId = (started.body as { conversation: { id: string } }).conversation.id;
  await post(`/plans/${planId}/send`, { conversation_id: conversationId });
  await post(`/boards/${boardId}/shares`, {
    kind: 'conversation',
    conversation_id: conversationId,
  });

  const [design] = await h.db.sql<{ id: string }[]>`
    INSERT INTO design_projects (owner_user_id, title, room_type)
    VALUES (${ho.userId}, 'Study', 'study') RETURNING id`;
  const [version] = await h.db.sql<{ id: string }[]>`
    INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai)
    VALUES (${design!.id}, ${ho.userId}, 1, 'ai_redesign', ${await file('ai_output')},
            ${await file('ai_input')}, true) RETURNING id`;
  await post(`/rooms/versions/${version!.id}/send`, { conversation_id: conversationId });
  coverId = await file('board_cover');
  await h.db
    .sql`UPDATE messages SET card = card || jsonb_build_object('cover_file_id', ${coverId}::text)
                  WHERE conversation_id = ${conversationId} AND kind = 'board'`;

  const [projectShare] = await h.db.sql<{ id: string }[]>`
    SELECT id FROM enquiry_project_shares WHERE conversation_id = ${conversationId}`;
  const [designShare] = await h.db.sql<{ id: string }[]>`
    SELECT id FROM redesign_shares WHERE conversation_id = ${conversationId}`;
  reads.plan = `/plans/by-conversation/${conversationId}/${planId}`;
  reads.room_design = `/rooms/received/${conversationId}/${designShare!.id}`;
  reads.board = `/shared-boards/by-conversation/${conversationId}/${boardId}`;
  reads.board_details = `${reads.board}/details`;
  reads.board_extras = `${reads.board}/extras`;
  reads.board_canvas = `${reads.board}/canvas`;
  reads.project_and_brief = `/conversations/${conversationId}/project-shares/${projectShare!.id}`;
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  const rl = await h.valkey.keys('rl:*');
  if (rl.length) await h.valkey.del(...rl);
});

describe('share access checks', () => {
  it.each(['homeowner', 'professional'])(
    'every shared read and card follows the pair state, set by the %s',
    async (side) => {
      const [from, to] = side === 'homeowner' ? [ho.userId, pro.userId] : [pro.userId, ho.userId];
      const open = {
        board: { state: 'active', title: 'Warm neutrals', cover: true },
        plan: { shared: true, current_version: 1 },
      };
      const closed = {
        board: { state: 'revoked', title: '', cover: false },
        plan: { shared: false, current_version: null },
      };
      for (const who of [ho, pro]) {
        expect(await statuses(who.token)).toEqual(every(200));
        expect(await cards(who.token)).toEqual(open);
      }
      await h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${from}, ${to})`;
      for (const who of [ho, pro]) {
        // An owner's own board stays theirs to read; every other share read closes for both.
        const own = who === ho ? 200 : 404;
        expect(await statuses(who.token)).toEqual({
          ...every(404),
          board: own,
          board_details: own,
          board_extras: own,
          board_canvas: own,
        });
        expect(await cards(who.token)).toEqual(closed);
      }
      await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${from}`;
      for (const who of [ho, pro]) expect(await statuses(who.token)).toEqual(every(200));
    },
  );

  it('a file behind a share answers its owner only', async () => {
    const read = (token: string) =>
      request(k.server()).get(`/api/v1/files/${coverId}?variant=thumb`).set(bearer(token));
    expect((await read(ho.token)).status).toBe(302);
    expect((await read(pro.token)).status).toBe(404);
  });
});
