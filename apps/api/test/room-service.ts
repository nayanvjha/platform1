import type { IntelligenceRateBook, room } from '@tatva/contracts';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { recordedService } from '../../../packages/core/testing/recorded-service';

const KEY = 'k'.repeat(40);

/** Starts the recorded room service (packages/core/testing/recorded-service.ts) for one test file. */
export async function startRoomService(name: string): Promise<() => Promise<void>> {
  const service = recordedService(join(__dirname, `fixtures/room-service/${name}.json.gz`));
  const server: Server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (d: Buffer) => parts.push(d));
    req.on('end', () => {
      void service.ask(req.url!, Buffer.concat(parts).toString('utf8')).then((a) => {
        res.writeHead(a.status, { 'content-type': 'application/json' });
        res.end(a.body);
      });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  process.env.ROOM_ENGINE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.ROOM_ENGINE_KEY = KEY;
  return () => {
    service.keep();
    delete process.env.ROOM_ENGINE_URL;
    delete process.env.ROOM_ENGINE_KEY;
    return new Promise((r) => server.close(() => r()));
  };
}

// The steps of a room as a page takes them.
export type Project = room.Project;
export const newProject = (id: string = randomUUID()) =>
  ({
    ...{ schema: 'tatva-intelligence-project-1', id, title: 'New bedroom', turns: [], facts: [] },
    ...{ asked: [], open: [], not_used: [], to_confirm: [], concepts: [], concept_notes: [] },
    ...{ versions: [], current: null, proposal: null, proposal_options: null, pending: null },
    ...{ decisions: [], runs: [] },
  }) as unknown as Project;
export const withRates = (p: Project, rates: IntelligenceRateBook) => ({ ...p, rates }) as Project;

export async function step(project: Project, job: room.RoomJob): Promise<room.RoomDone> {
  const res = await fetch(`${process.env.ROOM_ENGINE_URL}/v1/room`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ project, job }),
  });
  if (!res.ok) throw new Error(`the room service answered ${res.status}: ${await res.text()}`);
  return (await res.json()) as room.RoomDone;
}
export const handle = (p: Project, words: string) => step(p, { do: 'say', words });
export const choose = (p: Project, id: string) => step(p, { do: 'choose', id });
export const accept = (p: Project) => step(p, { do: 'accept', way: null });
export const takeBrief = (p: Project, words: string) => step(p, { do: 'take', words });
export const correctBrief = (p: Project, change: room.Correction) =>
  step(p, { do: 'correct', change });
export const designBrief = (p: Project) => step(p, { do: 'design' });
export const clientBrief = async (p: Project) => (await step(p, { do: 'read' })).brief!;
