import {
  ConsultationCreated,
  HomeRoomSaved,
  QuoteCheckResult,
  RoomShareList,
  RoomSharePreview,
  SharedRooms,
  type room,
} from '@tatva/contracts';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { firstRoom, standInRooms, type StandIn } from './stand-in-rooms';

/** One room to one professional after a yes, taken back, and a quotation beside it. */
type Kit = ReturnType<typeof conversationKit>;
type Person = Awaited<ReturnType<Kit['homeowner']>>;
let h: Harness;
let k: Kit;
let engine: StandIn;
let me: Person;
let other: Person;
let pro: Awaited<ReturnType<Kit['verifiedPro']>>;
let pro2: typeof pro;
let mine: room.Project;

const QUOTED: QuoteCheckResult = {
  pieces: [],
  extra: [],
  not_checked: ['1'],
  guesses: [],
  look_again: [],
  not_work: [],
  ask_about: [],
};

const flag = (key: string, enabled: boolean) =>
  h.db
    .sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${`features.${key}`}`;
const call = (token: string, method: 'get' | 'post' | 'put', path: string, body?: object) => {
  const r = request(h.app.getHttpServer())[method](`/api/v1${path}`).set(bearer(token));
  return body === undefined ? r : r.send(body);
};
const preview = async (price = 'no', budget = 'no', version = 1) =>
  RoomSharePreview.parse(
    (
      await call(
        me.token,
        'get',
        `/home-rooms/${mine.id}/share-preview?version=${version}&price=${price}&budget=${budget}`,
      ).expect(200)
    ).body,
  );
const parcel = (fingerprint: string, professional_id: string, over: object = {}) => ({
  consultation: {
    professional_id,
    room_type: 'bedroom',
    budget_band: '5_to_15l',
    timeline: 'exploring',
    mode: 'message_first',
    client_msg_id: randomUUID(),
  },
  share: {
    room_id: mine.id,
    version: 1,
    with_price: false,
    with_budget: false,
    fingerprint,
    ...over,
  },
});
const send = (body: object, key: string = randomUUID(), by = me) =>
  call(by.token, 'post', `/home-rooms/${mine.id}/send`, body).set('Idempotency-Key', key);
const rows = async (sql = h.db.sql) => Number((await sql`SELECT count(*) FROM room_shares`)[0]!.count); // prettier-ignore
const seen = async (token: string, conversation: string) =>
  SharedRooms.parse((await call(token, 'get', `/conversations/${conversation}/rooms`).expect(200)).body).data; // prettier-ignore

beforeAll(async () => {
  engine = await standInRooms(QUOTED);
  h = await createHarness({ valkeyDb: 9 });
  const needed = [
    'plan_studio',
    'lab_room_page',
    'lab_room_save',
    'mvx_consultation',
    'mvx_directory_v2',
  ];
  for (const f of needed) await flag(f, true);
  k = conversationKit(h, '9765');
  pro = await k.verifiedPro('Meera Shah');
  pro2 = await k.verifiedPro('Nikhil Rao');
  me = await k.homeowner('Room Person', 'homeowner');
  other = await k.homeowner('Other Person', 'homeowner');
  mine = firstRoom();
  mine.turns = [
    {
      n: 1,
      from: 'customer',
      text: 'I need a bed and a wardrobe. My mother Kamala needs a low bed.',
    },
  ];
  HomeRoomSaved.parse(
    (
      await call(me.token, 'put', `/home-rooms/${mine.id}`, {
        project: mine,
        revision: null,
      }).expect(200)
    ).body,
  );
});
afterAll(async () => {
  await h.close();
  engine.close();
});

describe('sending a room', () => {
  it('is not there until its switch is on', async () => {
    const read = `/home-rooms/${mine.id}/share-preview?version=1&price=no&budget=no`;
    await call(me.token, 'get', read).expect(404);
    await send(parcel('a'.repeat(64), pro.proId)).expect(404);
    await call(me.token, 'get', `/home-rooms/${mine.id}/shares`).expect(404);
    await flag('lab_send_room', true);
    await call(me.token, 'get', read).expect(200);
    await call(other.token, 'get', read).expect(404);
    await request(h.app.getHttpServer()).get(`/api/v1${read}`).expect(401);
  });

  it('shows all that will be shared, shares nothing by showing it, and holds back price and budget', async () => {
    const plain = await preview();
    expect(plain.content.pieces.map((p) => p.piece)).toEqual(expect.arrayContaining(['Wardrobe', 'Bed'])); // prettier-ignore
    expect(plain.content.pieces.every((p) => p.amount_paise === null)).toBe(true);
    expect([plain.content.total_paise, plain.content.budget_paise]).toEqual([null, null]);
    expect(plain.budget_known).toBe(true);
    // Nothing the person said goes along.
    expect(JSON.stringify(plain)).not.toMatch(/Kamala|mother/);
    const full = await preview('yes', 'yes');
    expect(full.content.budget_paise).toBeGreaterThan(0);
    expect(full.content.total_paise).toBeGreaterThan(0);
    expect(full.fingerprint).not.toBe(plain.fingerprint);
    expect((await preview()).fingerprint).toBe(plain.fingerprint);
    expect(await rows()).toBe(0);
  });

  it('refuses what was not read, and then makes no request either', async () => {
    const plain = await preview();
    // Ticked after reading, or another version, or a made-up fingerprint.
    const ticked = await send(parcel(plain.fingerprint, pro.proId, { with_price: true }));
    expect([ticked.status, ticked.body.error.details.reason]).toEqual([409, 'room_changed']);
    await send(parcel('b'.repeat(64), pro.proId)).expect(409);
    await send(parcel(plain.fingerprint, pro.proId, { version: 2 })).expect(404);
    await send(parcel(plain.fingerprint, pro.proId, { room_id: randomUUID() })).expect(404);
    await send(parcel(plain.fingerprint, pro.proId), randomUUID(), other).expect(404);
    await send(parcel(plain.fingerprint, randomUUID())).expect(404);
    const [made] = await h.db.sql`SELECT count(*)::int AS n FROM consultation_requests`;
    expect([await rows(), made!.n]).toEqual([0, 0]);
  });

  it('goes once with the request, to that professional alone, exactly as read', async () => {
    const read = await preview();
    const body = parcel(read.fingerprint, pro.proId);
    const key = randomUUID();
    const sent = ConsultationCreated.parse((await send(body, key).expect(201)).body);
    const conversation = sent.conversation.id;
    const again = await send(body, key).expect(201);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(await rows()).toBe(1);

    const [theirs] = await seen(pro.token, conversation);
    expect(theirs).toMatchObject({ withdrawn_at: null, mine: false });
    expect(theirs!.content).toEqual(read.content);
    expect((await seen(me.token, conversation))[0]!.mine).toBe(true);
    for (const t of [pro2.token, other.token])
      await call(t, 'get', `/conversations/${conversation}/rooms`).expect(404);

    const list = RoomShareList.parse(
      (await call(me.token, 'get', `/home-rooms/${mine.id}/shares`).expect(200)).body,
    ).data;
    expect(list).toMatchObject([
      { professional: 'Meera Shah', version: 1, with_price: false, with_budget: false },
    ]);
    // Another person asking about this room learns nothing.
    const none = await call(other.token, 'get', `/home-rooms/${mine.id}/shares`).expect(200);
    expect(none.body.data).toEqual([]);

    // Only the person who sent it takes it back.
    await call(pro.token, 'post', `/room-shares/${list[0]!.id}/withdraw`).expect(404);
    await call(other.token, 'post', `/room-shares/${list[0]!.id}/withdraw`).expect(404);
    expect((await seen(pro.token, conversation))[0]!.content).not.toBeNull();
    await call(me.token, 'post', `/room-shares/${list[0]!.id}/withdraw`).expect(204);
    await call(me.token, 'post', `/room-shares/${list[0]!.id}/withdraw`).expect(204);
    const [gone] = await seen(pro.token, conversation);
    expect(gone!.content).toBeNull();
    expect(gone!.withdrawn_at).not.toBeNull();
    const [kept] = await h.db.sql`SELECT content FROM room_shares`;
    expect(kept!.content).toBeNull();
    // Taken back stays taken back, in the database too.
    await expect(
      h.db.sql`UPDATE room_shares SET content = '{}'::jsonb, withdrawn_at = NULL`,
    ).rejects.toThrow(/room_shares_frozen/);
  });

  it('sent again to the same professional, replaces what they have', async () => {
    await send(parcel((await preview()).fingerprint, pro.proId));
    const read = await preview('yes', 'no');
    const sent = await send(parcel(read.fingerprint, pro.proId, { with_price: true }));
    const shared = await seen(pro.token, sent.body.conversation.id);
    expect(shared.filter((s) => s.content)).toHaveLength(1);
    expect(shared[0]!.content!.total_paise).toBe(read.content.total_paise);
  });
});

describe('a quotation beside the room', () => {
  const lines = [
    { id: '1', text: 'Wardrobe', quantity: 1, unit: 'nos', amount_paise: 9_000_000, is: null },
  ];
  const ask = (body: object, by = me) =>
    call(by.token, 'post', `/home-rooms/${mine.id}/quotation-check`, body);

  it('is read for the owner alone, while its switch is on, and hands the answer back whole', async () => {
    await ask({ version: 1, lines }).expect(404);
    await flag('lab_quote_check', true);
    await ask({ version: 1, lines }, other).expect(404);
    await ask({ version: 1, lines: [] }).expect(400);
    const r = await ask({ version: 1, lines }).expect(200);
    expect(QuoteCheckResult.parse(r.body)).toEqual(QUOTED);
  });
});
