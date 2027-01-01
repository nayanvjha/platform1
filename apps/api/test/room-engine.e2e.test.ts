import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { RoomDesigns } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { firstRoom } from './stand-in-rooms';

/** The API's side of the engine service, against a stand-in that answers as told. */
const KEY = 'k'.repeat(40);
const done = {
  project: { schema: 'tatva-intelligence-project-1', id: randomUUID(), versions: [] },
  reply: { kind: 'chosen', text: 'Here is a plan', questions: [] },
};
let h: Harness;
let engine: Server;
let answer: { status: number; body: unknown } = { status: 200, body: done };
const seen: { url?: string; key?: string; body: unknown }[] = [];
const step = (body: object) => request(h.app.getHttpServer()).post('/api/v1/room/step').send(body);
const start = { project: null, job: { do: 'start', words: 'My bedroom is 12 by 14 feet.' } };
const flag = (on: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled: on })}::text::jsonb
            WHERE key = 'features.lab_room_page'`;

beforeAll(async () => {
  engine = createServer((req, res) => {
    let raw = '';
    req.on('data', (d: Buffer) => (raw += d.toString()));
    req.on('end', () => {
      seen.push({ url: req.url, key: req.headers.authorization, body: JSON.parse(raw) });
      res.writeHead(answer.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer.body));
    });
  });
  await new Promise<void>((r) => engine.listen(0, '127.0.0.1', r));
  process.env.ROOM_ENGINE_URL = `http://127.0.0.1:${(engine.address() as AddressInfo).port}`;
  process.env.ROOM_ENGINE_KEY = KEY;
  h = await createHarness({ valkeyDb: 8 });
});
afterAll(async () => {
  delete process.env.ROOM_ENGINE_URL;
  delete process.env.ROOM_ENGINE_KEY;
  await h.close();
  engine.close();
});

describe('POST /room/step', () => {
  it('is not there until the switch is on, and asks the engine nothing', async () => {
    await step(start).expect(404);
    expect(seen).toEqual([]);
  });

  it('passes a guest’s step on with the key, and the answer back whole', async () => {
    await flag(true);
    const r = await step(start).expect(200);
    expect(r.body).toEqual(done);
    expect(r.headers['cache-control']).toBe('private, no-store');
    expect(seen).toEqual([{ url: '/v1/room', key: `Bearer ${KEY}`, body: start }]);
  });

  it('has a room drawn, and passes a plan it cannot read no further', async () => {
    const drawing = { key: 'k', pieces: ['bed'], parts: [{ id: 'bed', kind: 'piece', more: 1 }] };
    answer = { status: 200, body: { drawing } };
    const plan = firstRoom().versions[0]!.scene;
    const ask = (body: object) =>
      request(h.app.getHttpServer()).post('/api/v1/room/drawing').send(body);
    expect((await ask({ scene: plan, finish: 'teak' }).expect(200)).body).toEqual({ drawing });
    expect(seen.at(-1)!.url).toBe('/v1/drawing');
    const before = seen.length;
    await ask({ scene: {}, finish: 'teak' }).expect(400);
    expect(seen).toHaveLength(before);
    answer = { status: 200, body: done };
  });

  it('has three designs worked out, and passes on only what a page shows', async () => {
    const plan = firstRoom().versions[0]!.scene;
    const body = { scene: plan, finish: 'teak', words: 'no blue', budget_paise: 30_000_000, price_paise: null, round: 2 }; // prettier-ignore
    const ask = (b: object) => request(h.app.getHttpServer()).post('/api/v1/room/designs').send(b);
    const design = {
      ...{
        title: 'Example',
        idea: 'A made-up room.',
        mood: 'inside words',
        keep: ['inside words'],
      },
      colours: [
        { where: 'cushion', hex: '#8A3F2B', name: 'brick', share: 0.01 },
        { where: 'wall', hex: '#4F6B4A', name: 'moss', share: 0.3 },
        { where: 'art', hex: '#4F6B4A', name: 'moss', share: 0.01 },
      ],
      materials: [{ where: 'Curtains', what: 'plain cotton' }],
      decisions: [{ topic: 'Walls', what: 'Moss', why: 'An example.', ground: 'inside words' }],
      light: [{ what: 'A lamp', lumens: 400, why: 'inside words' }],
      ...{ light_note: ['inside words'], weak: [], open: ['The floor is not recorded.'] },
    };
    answer = { status: 200, body: { designs: [design, design], previews: ['iVBORw0K'], picture: null } }; // prettier-ignore
    const before = seen.length;
    await ask(body).expect(404);
    expect(seen).toHaveLength(before);
    const on = (enabled: boolean) =>
      h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::text::jsonb
                WHERE key = 'features.lab_room_designs'`;
    await on(true);
    const r = await ask(body).expect(200);
    const { round, ...rest } = body;
    expect(seen.at(-1)).toMatchObject({
      url: '/v1/design',
      body: { ...rest, seed: `round-${round}`, previews: true },
    });
    const got = RoomDesigns.parse(r.body);
    expect(JSON.stringify(got)).not.toContain('inside words');
    expect(got.designs[0]!.colours.map((c) => c.where)).toEqual(['Walls', 'Cushions']);
    expect(got.designs.map((d) => d.drawing)).toEqual(['iVBORw0K', null]);
    expect(got.open).toEqual(['The floor is not recorded.']);
    await ask({ ...body, seed: 'mine' }).expect(400);
    // Furniture and ceiling too: a switch of its own, and what the service remembers stays behind.
    const more = { ...body, furnish: true };
    await ask(more).expect(404);
    const furnish = (enabled: boolean) =>
      h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::text::jsonb
                WHERE key = 'features.lab_room_furnish'`;
    await furnish(true);
    const lamp = 'a lamp with a round shade';
    const size_mm = { width: 300, depth: 300, height: 500 };
    answer = {
      status: 200,
      body: {
        designs: [design],
        previews: [],
        furnished: {
          memory: 'inside words',
          apart: 'inside words',
          designs: [{ id: 'inside words', pieces: [{ what: lamp, size_mm, use: ['glows softly'], form: 'inside words' }] }], // prettier-ignore
          directions: [
            {
              points: [
                { topic: 'Theme', says: ['inside words'] },
                { topic: 'Ceiling', says: ['Wooden beams', 'Room for everybody to stand'] },
                { topic: 'Lights and fan', says: ['A lamp with a round shade'] },
              ],
            },
          ],
        },
      },
    };
    const full = RoomDesigns.parse((await ask(more).expect(200)).body);
    expect(seen.at(-1)).toMatchObject({ body: { furnish: { shell: true } } });
    expect(JSON.stringify(full)).not.toContain('inside words');
    expect(full.designs[0]).toMatchObject({
      pieces: [{ what: lamp, size_mm, why: ['glows softly'] }],
      surfaces: [{ where: 'Ceiling', what: 'Wooden beams. Room for everybody to stand' }],
    });
    // The plain ask stays plain.
    expect((await ask(body).expect(200)).body.designs[0]).not.toHaveProperty('pieces');
    expect(JSON.stringify(seen.at(-1))).not.toContain('furnish');
    await furnish(false);
    await on(false);
    answer = { status: 200, body: done };
  });

  it('turns away what is not a step before the engine sees it', async () => {
    const before = seen.length;
    await step({ project: null, job: { do: 'say', words: 'wider' } }).expect(400);
    await step({ ...start, more: 1 }).expect(400);
    expect(seen).toHaveLength(before);
  });

  it('says the service is away, and nothing of why, when the engine fails or answers oddly', async () => {
    for (const a of [
      { status: 503, body: { error: 'busy' } },
      { status: 500, body: { error: 'inside words' } },
      { status: 200, body: { hello: 1 } },
    ]) {
      answer = a;
      const r = await step(start).expect(503);
      expect(JSON.stringify(r.body)).not.toMatch(/inside words|hello|busy/);
    }
  });

  it('takes a look only while that switch is on too, and only one it knows', async () => {
    const looks = (on: boolean) =>
      h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled: on })}::text::jsonb
                WHERE key = 'features.lab_room_looks'`;
    answer = { status: 200, body: done };
    const project = { ...done.project, title: 'Room', turns: [], facts: [], current: null };
    const look = (id: string) => ({ project, job: { do: 'look', look: id } });
    const before = seen.length;
    await step(look('walnut-grey')).expect(404);
    await looks(true);
    await step(look('walnut-grey')).expect(200);
    await step(look('gold')).expect(400);
    expect(seen).toHaveLength(before + 1);
    await looks(false);
    await step(look('walnut-grey')).expect(404);
  });

  it('stops one address after 30 in a minute', async () => {
    answer = { status: 200, body: done };
    const all = await Promise.all(Array.from({ length: 31 }, () => step(start)));
    expect(all.some((r) => r.status === 429)).toBe(true);
  });
});
