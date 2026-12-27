import { RoomShareContent, type room, type RoomShareAsk } from '@tatva/contracts';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import steps from '../../../packages/core/testing/bedroom-steps.json';

/** One bedroom with a price, and the same room after one accepted change, as the room service gave them. */
export const firstRoom = () => structuredClone(steps.start.project) as unknown as room.Project;
export const changedRoom = () => structuredClone(steps.accepted.project) as unknown as room.Project;

const known = new Map(
  [...firstRoom().versions, ...changedRoom().versions].map((v) => [
    JSON.stringify([v.n, v.title]),
    v.estimate.total_paise,
  ]),
);

export interface StandIn {
  /** Answers with a failure while this is true. */
  away: boolean;
  asked: number;
  close: () => void;
}

/** Stands in for the room service: it knows two designs and works nothing out. */
export async function standInRooms(quote?: object): Promise<StandIn> {
  const state: StandIn = { away: false, asked: 0, close: () => undefined };
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (d: Buffer) => (raw += d.toString()));
    req.on('end', () => {
      state.asked++;
      res.writeHead(state.away ? 500 : 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer(req.url!, JSON.parse(raw), quote)));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  process.env.ROOM_ENGINE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.ROOM_ENGINE_KEY = 'k'.repeat(40);
  state.close = () => {
    delete process.env.ROOM_ENGINE_URL;
    delete process.env.ROOM_ENGINE_KEY;
    server.close();
  };
  return state;
}

function answer(url: string, body: unknown, quote?: object): unknown {
  if (url.endsWith('/check'))
    return {
      wrong: (body as { versions: room.Version[] }).versions
        .filter((v) => known.get(JSON.stringify([v.n, v.title])) !== v.estimate.total_paise)
        .map((v) => ({ n: v.n, why: 'price' })),
    };
  if (url.endsWith('/quote')) return quote;
  const { version, with_price, budget_paise } = body as RoomShareAsk;
  return RoomShareContent.parse({
    title: 'Bedroom',
    version: version.n,
    pieces: ['Wardrobe', 'Bed'].map((piece) => ({
      piece,
      facts: ['As planned'],
      amount_paise: with_price ? 100 : null,
    })),
    total_paise: with_price ? version.estimate.total_paise : null,
    budget_paise,
    not_included: [],
    finish: version.options.finish,
    plan: version.scene,
  });
}
