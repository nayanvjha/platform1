import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';

/**
 * Tatva's room service is not in this repository, so its answers in tests are ones it gave before:
 * a request that is the same but for its ids and times gets the same answer. After a test asks something new,
 * record it with the service running beside the tests, until two runs in a row pass:
 *
 *   ROOM_SERVICE_RECORD=http://127.0.0.1:4210 ROOM_SERVICE_KEY=… pnpm vitest run test/<file>
 *
 * A run that asked nothing new keeps only the answers it used.
 */
interface Answer {
  status: number;
  body: string;
}
/** What differs from run to run: ids, and the moment something was saved. */
const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const TIME = /\d{4}-\d\d-\d\dT[\d:.]+Z/g;

export function recordedService(file: string) {
  const live = process.env.ROOM_SERVICE_RECORD;
  const kept: Record<string, Answer> = existsSync(file)
    ? (JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')) as Record<string, Answer>)
    : {};
  const used: Record<string, Answer> = {};
  let asked = false;
  return {
    async ask(url: string, raw: string): Promise<Answer> {
      const ids = [...new Set(raw.match(ID) ?? [])];
      // Two moments can fall in one millisecond, so each is known by its place and not its value.
      const times: string[] = [...(raw.match(TIME) ?? [])];
      const plain = raw.replace(ID, (id) => `<id ${ids.indexOf(id)}>`).replace(TIME, '<time>');
      const key = createHash('sha256').update(`${url}\n${plain}`).digest('base64url').slice(0, 16);
      if (live && !kept[key]) {
        asked = true;
        const res = await fetch(`${live}${url}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${process.env.ROOM_SERVICE_KEY}`,
          },
          body: raw,
        });
        const body = (await res.text())
          .replace(ID, (id) => (ids.includes(id) ? `<id ${ids.indexOf(id)}>` : id))
          .replace(TIME, (t) => (times.includes(t) ? `<time ${times.indexOf(t)}>` : t));
        kept[key] = { status: res.status, body };
      }
      const found = kept[key];
      if (!found) return { status: 500, body: '{"error":"not_recorded"}' };
      used[key] = found;
      const body = found.body
        .replace(/<id (\d+)>/g, (_, n: string) => ids[Number(n)]!)
        .replace(/<time (\d+)>/g, (_, n: string) => times[Number(n)]!);
      return { status: found.status, body };
    },
    /** Writes the answers when recording. `all` for a file that several runs share. */
    keep(all = false) {
      if (!live) return;
      const rows = Object.entries(all || asked ? kept : used).sort(([a], [b]) => (a < b ? -1 : 1));
      writeFileSync(file, gzipSync(JSON.stringify(Object.fromEntries(rows)), { level: 9 }));
    },
  };
}
