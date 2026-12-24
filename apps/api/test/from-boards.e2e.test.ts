import { randomUUID } from 'node:crypto';
import {
  ErrorEnvelope,
  HomeProjectFromBoardsResult,
  ProjectAssetList,
  ProjectSavedNotes,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * UX-06 on the real AppModule: `POST /home-projects/from-boards` links the member's own boards to
 * a new project or one they can edit, copying nothing (AC-2); the same request repeated links each
 * board once (AC-4); a board of another member is 403 every time (AC-5); unlinking removes only the
 * asset row; with `smc_journey` off the route is 404.
 */
let h: Harness;
type Member = { token: string; userId: string };
let me: Member;
let other: Member;

const server = () => h.app.getHttpServer();
const API = '/api/v1';
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const post = (t: string, body: object, key: string | null = randomUUID()) => {
  const r = request(server()).post(`${API}/home-projects/from-boards`).set(bearer(t));
  return (key ? r.set('Idempotency-Key', key) : r).send(body);
};
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;

async function boardOf(who: Member, name: string, notes = 2): Promise<string> {
  const [b] = await h.db.sql<{ id: string }[]>`
    INSERT INTO boards (owner_user_id, name) VALUES (${who.userId}, ${name}) RETURNING id`;
  for (let i = 0; i < notes; i += 1)
    await h.db.sql`
      INSERT INTO board_items (board_id, kind, note_text, added_by_user_id)
      VALUES (${b!.id}, 'note', ${`Liked ${i}`}, ${who.userId})`;
  return b!.id;
}

const itemCount = async () =>
  Number((await h.db.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM board_items`)[0]?.n ?? 0);
const boardCount = async () =>
  Number((await h.db.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM boards`)[0]?.n ?? 0);

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  const k = conversationKit(h, '9874');
  me = await k.homeowner('Asha Rao', 'homeowner');
  other = await k.homeowner('Neha Jain', 'homeowner');
  await h.valkey.flushdb();
  for (const f of ['features.project_spine', 'features.boards', 'features.smc_journey'])
    await setting(f, { enabled: true });
});

afterAll(async () => {
  await h?.close();
});

describe('POST /home-projects/from-boards (UX-06)', () => {
  it('creates "My home" with three boards linked, nothing copied, and is idempotent', async () => {
    const ids = [
      await boardOf(me, 'Kitchen'),
      await boardOf(me, 'Bedroom'),
      await boardOf(me, 'Balcony'),
    ];
    const [items, boards] = [await itemCount(), await boardCount()];
    const key = randomUUID();
    const first = HomeProjectFromBoardsResult.parse(
      (await post(me.token, { board_ids: ids }, key).expect(201)).body,
    );
    expect(first).toMatchObject({ linked: 3, skipped: 0 });
    // AC-4: the same request twice more links nothing new and makes no second project.
    for (let i = 0; i < 2; i += 1) {
      const again = await post(me.token, { board_ids: ids }, key).expect(201);
      expect(again.headers['idempotent-replayed']).toBe('true');
      expect(HomeProjectFromBoardsResult.parse(again.body).project_id).toBe(first.project_id);
    }
    const projects = await h.db.sql<{ name: string }[]>`
      SELECT name FROM home_projects WHERE owner_user_id = ${me.userId} AND deleted_at IS NULL`;
    expect(projects.map((p) => p.name)).toEqual(['My home']);
    const links = await h.db.sql<{ board_id: string; source_kind: string }[]>`
      SELECT board_id, source_kind FROM project_assets
       WHERE project_id = ${first.project_id} AND kind = 'board' AND deleted_at IS NULL`;
    expect(links.map((l) => l.board_id).sort()).toEqual([...ids].sort());
    expect(new Set(links.map((l) => l.source_kind))).toEqual(new Set(['board']));
    // AC-2: no board or item copied.
    expect(await itemCount()).toBe(items);
    expect(await boardCount()).toBe(boards);

    // FR-5: adding the same board to that project with a new key is "Already in this project".
    const dup = await post(me.token, { board_ids: [ids[0]], project_id: first.project_id });
    expect(dup.status).toBe(200);
    expect(HomeProjectFromBoardsResult.parse(dup.body)).toMatchObject({ linked: 0, skipped: 1 });

    // FR-6: unlinking removes the asset row only; the board and its saves stay.
    const assets = ProjectAssetList.parse(
      (
        await request(server())
          .get(`${API}/home-projects/${first.project_id}/assets`)
          .set(bearer(me.token))
          .expect(200)
      ).body,
    );
    const asset = assets.data.find((a) => a.kind === 'board' && a.ref_id === ids[0]);
    expect(asset).toBeDefined();
    await request(server())
      .delete(`${API}/home-projects/${first.project_id}/assets/${asset!.id}`)
      .set(bearer(me.token))
      .expect(204);
    const [kept] = await h.db.sql<{ deleted_at: Date | null }[]>`
      SELECT deleted_at FROM boards WHERE id = ${ids[0]!}`;
    expect(kept?.deleted_at).toBeNull();
    expect(await itemCount()).toBe(items);
  });

  it("refuses another member's board with 403, every time, and writes nothing", async () => {
    const mine = await boardOf(me, 'Study');
    const theirs = await boardOf(other, 'Their saves');
    const before = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM home_projects WHERE owner_user_id = ${me.userId}`;
    for (let i = 0; i < 10; i += 1) {
      const r = await post(me.token, { board_ids: [mine, theirs] });
      expect(r.status).toBe(403);
      expect(codeOf(r.body)).toBe('FORBIDDEN');
    }
    const after = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM home_projects WHERE owner_user_id = ${me.userId}`;
    expect(after[0]?.n).toBe(before[0]?.n);
  });

  it('refuses more than 20 boards and a request without an idempotency key', async () => {
    const ids = Array.from({ length: 21 }, () => randomUUID());
    expect(codeOf((await post(me.token, { board_ids: ids }).expect(400)).body)).toBe(
      'VALIDATION_FAILED',
    );
    const b = await boardOf(me, 'Hall', 0);
    expect(codeOf((await post(me.token, { board_ids: [b] }, null).expect(400)).body)).toBe(
      'IDEMPOTENCY_KEY_REQUIRED',
    );
  });

  it('shows people on the project the board’s name, and does not let them open it', async () => {
    const b = await boardOf(me, 'Private saves');
    const made = HomeProjectFromBoardsResult.parse(
      (await post(me.token, { board_ids: [b] }).expect(201)).body,
    );
    await h.db.sql`
      INSERT INTO project_members (project_id, user_id, role, status, invited_by)
      VALUES (${made.project_id}, ${other.userId}, 'editor', 'active', ${me.userId})`;
    const get = (t: string, path: string) => request(server()).get(`${API}${path}`).set(bearer(t));
    const seen = ProjectAssetList.parse(
      (await get(other.token, `/home-projects/${made.project_id}/assets`).expect(200)).body,
    );
    expect(seen.data.map((a) => [a.ref_id, a.title])).toEqual([[b, 'Private saves']]);
    await get(me.token, `/boards/${b}`).expect(200);
    const refused = await get(other.token, `/boards/${b}`).expect(404);
    expect(codeOf(refused.body)).toBe('BOARD_NOT_FOUND');
  });

  it('reads back the notes on linked saves, whole, to their writer only (FR-7)', async () => {
    const long = `Warm light ${'x'.repeat(260)}`;
    const b = await boardOf(me, 'Noted', 3);
    const loose = await boardOf(me, 'Not linked', 1);
    const items = await h.db.sql<{ id: string }[]>`
      SELECT id FROM board_items WHERE board_id = ${b} ORDER BY id`;
    await h.db.sql`UPDATE board_items SET item_note = ${long} WHERE id = ${items[0]!.id}`;
    await h.db.sql`UPDATE board_items SET item_note = 'The arch' WHERE id = ${items[1]!.id}`;
    await h.db.sql`UPDATE board_items SET item_note = 'Elsewhere' WHERE board_id = ${loose}`;
    const made = HomeProjectFromBoardsResult.parse(
      (await post(me.token, { board_ids: [b] }).expect(201)).body,
    );
    const read = (t: string) =>
      request(server()).get(`${API}/home-projects/${made.project_id}/saved-notes`).set(bearer(t));
    const mine = ProjectSavedNotes.parse((await read(me.token).expect(200)).body);
    expect(mine.notes.map((n) => n.note).sort()).toEqual(['The arch', long]);
    expect(codeOf((await read(other.token).expect(404)).body)).toBe('PROJECT_NOT_FOUND');
    await h.db.sql`
      INSERT INTO project_members (project_id, user_id, role, status, invited_by)
      VALUES (${made.project_id}, ${other.userId}, 'editor', 'active', ${me.userId})`;
    expect(ProjectSavedNotes.parse((await read(other.token).expect(200)).body).notes).toEqual([]);
    await h.db.sql`
      UPDATE project_assets SET deleted_at = now()
       WHERE project_id = ${made.project_id} AND board_id = ${b}`;
    expect(ProjectSavedNotes.parse((await read(me.token).expect(200)).body).notes).toEqual([]);
  });

  it('carries ten different notes into the project exactly as they were written (AC-6)', async () => {
    const notes = [
      'Arch over the door',
      'लकड़ी का फ़र्श पसंद है',
      'Budget: keep it under what we said',
      '"Quotes" & <tags> stay as typed',
      'Two lines\nof thought',
      '100% cotton curtains; no velvet',
      "Mother's room needs a low bed",
      'emoji 🌿 by the window',
      'x'.repeat(280),
      'Pooja corner faces east?',
    ];
    const b = await boardOf(me, 'Ten notes', notes.length);
    const items = await h.db.sql<{ id: string }[]>`
      SELECT id FROM board_items WHERE board_id = ${b} ORDER BY id`;
    for (const [i, it] of items.entries())
      await h.db.sql`UPDATE board_items SET item_note = ${notes[i]!} WHERE id = ${it.id}`;
    const made = HomeProjectFromBoardsResult.parse(
      (await post(me.token, { board_ids: [b] }).expect(201)).body,
    );
    const read = ProjectSavedNotes.parse(
      (
        await request(server())
          .get(`${API}/home-projects/${made.project_id}/saved-notes`)
          .set(bearer(me.token))
          .expect(200)
      ).body,
    );
    expect(read.notes.map((n) => n.note).sort()).toEqual([...notes].sort());
  });

  it('is 404 while smc_journey is off', async () => {
    await setting('features.smc_journey', { enabled: false });
    await h.valkey.flushdb();
    const b = await boardOf(me, 'Porch', 0);
    expect(codeOf((await post(me.token, { board_ids: [b] }).expect(404)).body)).toBe('FEATURE_OFF');
    await setting('features.smc_journey', { enabled: true });
    await h.valkey.flushdb();
  });
});
