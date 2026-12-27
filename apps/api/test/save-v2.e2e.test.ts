import { randomUUID } from 'node:crypto';
import {
  BoardDetail,
  BoardSections,
  FiledItem,
  SaveSuggestion,
  SectionSuggestion,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * PT-04 save flow v2, server part: the section proposed from an idea's room, and filing the saved
 * item there (making the room's section when the board has none). Owner only, 404 while off.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let ho: Member;
let other: Member;

const BOARDS = '/api/v1/boards';
const call = (m: 'get' | 'post', path: string, who: Member = ho) =>
  request(k.server())[m](`${BOARDS}${path}`).set(bearer(who.token));
const overrides = (o: Record<string, boolean>) => h.db.sql`
  INSERT INTO settings (key, value) VALUES ('features.flags', ${JSON.stringify({ overrides: o })}::jsonb)
  ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
const ON = { collections: true, smc_board_sections: true, mvx_save_v2: true };

async function board(name: string, who: Member = ho): Promise<string> {
  const res = await call('post', '', who).set('Idempotency-Key', randomUUID()).send({ name });
  return BoardDetail.parse(res.body).id;
}
async function note(boardId: string, text: string, who: Member = ho): Promise<string> {
  const res = await call('post', `/${boardId}/items`, who)
    .set('Idempotency-Key', randomUUID())
    .send({ kind: 'note', note_text: text });
  expect(res.status).toBe(201);
  return (res.body as { item: { id: string } }).item.id;
}
const suggest = async (boardId: string, room: string) =>
  SectionSuggestion.parse(
    (await call('get', `/${boardId}/sections/suggest?room_type=${room}`).expect(200)).body,
  );
const file = (boardId: string, body: object, who: Member = ho) =>
  call('post', `/${boardId}/sections/file-item`, who).send(body);

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 15 });
  k = conversationKit(h, '9514');
  ho = await k.homeowner('Nisha Rao', 'homeowner');
  other = await k.homeowner('Kiran Das', 'homeowner');
});

afterAll(async () => {
  await overrides({});
  await h?.close();
});

describe('save flow v2 (PT-04)', () => {
  it('404 while mvx_save_v2 or smc_board_sections is off', async () => {
    await overrides({ ...ON, mvx_save_v2: false });
    const b = await board('Off board');
    const item = await note(b, 'Warm lamp');
    await call('get', `/${b}/sections/suggest?room_type=kitchen`).expect(404);
    await file(b, { item_id: item, room_type: 'kitchen' }).expect(404);
    await overrides({ ...ON, smc_board_sections: false });
    await call('get', `/${b}/sections/suggest?room_type=kitchen`).expect(404);
  });

  it('proposes creating the room section, then files the item there and reuses it', async () => {
    await overrides(ON);
    const b = await board('Pune flat');
    expect(await suggest(b, 'kitchen')).toEqual({ section: null, create_name: 'Kitchen' });
    const first = await note(b, 'Open shelves');
    const filed = FiledItem.parse(
      (await file(b, { item_id: first, room_type: 'kitchen' }).expect(200)).body,
    );
    expect(filed.created).toBe(true);
    expect(filed.section.name).toBe('Kitchen');
    expect(await suggest(b, 'kitchen')).toEqual({ section: filed.section, create_name: null });
    // A second idea of the same room goes into the same section, after the first.
    const second = await note(b, 'Brass handles');
    const again = FiledItem.parse(
      (await file(b, { item_id: second, room_type: 'kitchen' }).expect(200)).body,
    );
    expect(again).toEqual({ section: filed.section, created: false });
    const view = BoardSections.parse((await call('get', `/${b}/sections`).expect(200)).body);
    expect(view.sections).toHaveLength(1);
    expect(view.sections[0]!.item_ids).toEqual([first, second]);
    expect(view.sections[0]!.room_type).toBe('kitchen');
  });

  // PT-04 AC-4: ten rooms; the proposed section is the idea's own room every time.
  it.each([
    'kitchen',
    'living',
    'dining',
    'bedroom',
    'master_bedroom',
    'kids_bedroom',
    'bathroom',
    'balcony',
    'pooja',
    'study',
  ] as const)('proposes and files into the %s section', async (room) => {
    await overrides(ON);
    const b = await board(`Fixture ${room}`);
    const proposed = await suggest(b, room);
    expect(proposed.section).toBeNull();
    const filed = FiledItem.parse(
      (await file(b, { item_id: await note(b, 'Fixture idea'), room_type: room }).expect(200)).body,
    );
    expect(filed.section.name).toBe(proposed.create_name);
    const view = BoardSections.parse((await call('get', `/${b}/sections`).expect(200)).body);
    expect(view.sections.map((x) => [x.name, x.room_type])).toEqual([[proposed.create_name, room]]);
    expect(await suggest(b, room)).toEqual({ section: filed.section, create_name: null });
  });

  it('matches a section the member named as the room, whatever its case', async () => {
    await overrides(ON);
    const b = await board('Named board');
    await call('post', `/${b}/sections`).send({ name: 'living room' }).expect(200);
    const s = await suggest(b, 'living');
    expect(s.section?.name).toBe('living room');
    expect(s.create_name).toBeNull();
  });

  it("another member's board is 404 and an unknown item is 404", async () => {
    await overrides(ON);
    const b = await board('Mine');
    const item = await note(b, 'Jali screen');
    await call('get', `/${b}/sections/suggest?room_type=pooja`, other).expect(404);
    await file(b, { item_id: item, room_type: 'pooja' }, other).expect(404);
    await file(b, { item_id: randomUUID(), room_type: 'pooja' }).expect(404);
    // Nothing was made by the refused calls.
    const view = BoardSections.parse((await call('get', `/${b}/sections`).expect(200)).body);
    expect(view.sections).toHaveLength(0);
  });

  it("suggests the current project's board first, the same room's before the rest (FR-1)", async () => {
    await overrides(ON);
    const made = async (name: string, room_type?: string, who: Member = ho) => {
      const res = await call('post', '', who)
        .set('Idempotency-Key', randomUUID())
        .send({ name, ...(room_type ? { room_type } : {}) });
      return BoardDetail.parse(res.body).id;
    };
    const project = async (who: Member) => {
      const [p] = await h.db.sql<{ id: string }[]>`
        INSERT INTO home_projects (owner_user_id, name) VALUES (${who.userId}, 'Our flat') RETURNING id`;
      return p!.id;
    };
    const attach = (p: string, b: string, who: Member = ho) => h.db.sql`
      INSERT INTO project_assets (project_id, kind, board_id, source_kind, added_by)
      VALUES (${p}, 'board', ${b}, 'board', ${who.userId})`;
    const ask = async (query: string) =>
      SaveSuggestion.parse((await call('get', `/suggestion?${query}`).expect(200)).body);
    const p = await project(ho);
    const bath = await made('Project bath', 'bathroom');
    const living = await made('Project living', 'living');
    const loose = await made('Loose bath', 'bathroom');
    const last = await made('Last one');
    // A project with no board of theirs changes nothing.
    expect(await ask(`room_type=bathroom&project_id=${p}`)).toEqual({
      board_id: loose,
      reason: 'same_room',
    });
    await attach(p, bath);
    await attach(p, living);
    expect(await ask(`room_type=bathroom&project_id=${p}`)).toEqual({
      board_id: bath,
      reason: 'project',
    });
    expect(await ask(`room_type=kitchen&project_id=${p}`)).toEqual({
      board_id: living,
      reason: 'project',
    });
    // A request that names no project reads the answers it always did.
    expect(await ask('room_type=bathroom')).toEqual({ board_id: loose, reason: 'same_room' });
    expect(await ask('room_type=pooja')).toEqual({ board_id: last, reason: 'last_used' });
    // Someone else's project never lends its board, and a deleted project is not current.
    const q = await project(other);
    await attach(q, await made('Hers', 'bathroom', other), other);
    expect((await ask(`room_type=bathroom&project_id=${q}`)).board_id).toBe(loose);
    await h.db.sql`UPDATE home_projects SET deleted_at = now() WHERE id = ${p}`;
    expect((await ask(`room_type=bathroom&project_id=${p}`)).board_id).toBe(loose);
    await call('get', '/suggestion?project_id=nope').expect(400);
  });

  it('refuses a room it does not know', async () => {
    await overrides(ON);
    const b = await board('Bad room');
    await call('get', `/${b}/sections/suggest?room_type=garage_loft`).expect(400);
  });
});
