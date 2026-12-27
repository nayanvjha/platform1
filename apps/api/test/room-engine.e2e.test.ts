import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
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
