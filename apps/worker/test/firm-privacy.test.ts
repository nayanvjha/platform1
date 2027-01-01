import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { countFirmData, createDb, FIRM_DATA, setSqlScope, type DbHandle } from '@tatva/db';
import { createTempDatabase } from '@tatva/db/testing';
import { FIRM_ERASED_PREFIX, FIRM_EXPORT_JOB, FIRM_EXPORT_PREFIX } from '@tatva/storage';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runAiRetention } from '../src/ai/retention';
import { jobScope, runForFirm } from '../src/firm-jobs';
import { runDeletion } from '../src/jobs/deletion';
import { replayFirmErasures } from '../src/jobs/firm-erasure';
import {
  runFirmExport,
  runFirmExportSweep,
  type FirmExportContents,
} from '../src/jobs/firm-export';
import { MemoryStorage as Memory } from './ard-helpers';

/**
 * A firm's copy of its data, the end of old AI words, and a deletion that holds after a
 * backup is restored. Made-up firms, the worker's own database rights, storage in memory.
 */
class MemoryStorage extends Memory {
  listOlder(prefix: string): Promise<string[]> {
    return Promise.resolve([...this.objects.keys()].filter((k) => k.startsWith(prefix)));
  }
  override read(key: string): Promise<Buffer> {
    return super.read(key).catch(() => {
      throw Object.assign(new Error('gone'), { name: 'NoSuchKey' });
    });
  }
}
type Temp = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: Temp;
let db: DbHandle;
const storage = new MemoryStorage();
const worker = (url: string) =>
  createDb({ url: `${url}?role=tatva_worker`, max: 2, scope: jobScope });

interface Firm {
  id: string;
  owner: string;
  designer: string;
  file: string;
  run: string;
  mark: string;
}
let n = 0;
async function firm(mark: string): Promise<Firm> {
  n += 1;
  const d = String(n);
  return temp.sql.begin(async (tx) => {
    const id = async (q: PromiseLike<{ id?: string }[]>) => (await q)[0]!.id!;
    const person = (name: string, last: string) =>
      id(tx`INSERT INTO users (phone, name, status, active_role)
            VALUES (${`+9190418${d.padStart(2, '0')}0${last}0`}, ${name}, 'active', 'homeowner') RETURNING id`);
    const owner = await person(`Asha ${mark}`, '1');
    const designer = await person(`Dev ${mark}`, '2');
    const f = await id(tx`
      INSERT INTO firms (business_name, created_by_user_id) VALUES (${`${mark} Interiors`}, ${owner}) RETURNING id`);
    await tx`INSERT INTO firm_members (firm_id, user_id, role, status)
             VALUES (${f}, ${owner}, 'owner', 'active'), (${f}, ${designer}, 'designer', 'active')`;
    await tx`INSERT INTO firm_permissions (firm_id, purpose, allowed, wording_version, decided_by_user_id)
             VALUES (${f}, 'ai', true, 'draft-1', ${owner})`;
    const client = await id(tx`
      INSERT INTO firm_clients (firm_id, name, note)
      VALUES (${f}, ${`रवि ${mark}`}, ${`=HYPERLINK("http://x","${mark}"), "said, so"`}) RETURNING id`);
    const job = await id(tx`
      INSERT INTO projects (kind, firm_id, firm_client_id, title, status, created_by_user_id)
      VALUES ('external', ${f}, ${client}, ${`Bedroom ${mark}`}, 'proposed', ${owner}) RETURNING id`);
    await tx`INSERT INTO project_estimates (project_id, version) VALUES (${job}, 1)`;
    const file = async (name: string, scan: string, stored = true) => {
      const key = `made-up/${mark}-${name}`;
      if (stored) storage.objects.set(key, Buffer.from(`${mark} ${name}`));
      return id(tx`
        INSERT INTO files (owner_user_id, firm_id, purpose, storage_key, mime, size_bytes, sha256, scan_status,
                           moderation_status, exif_stripped, upload_completed_at)
        VALUES (${owner}, ${f}, 'project_export', ${key}, 'image/jpeg', 20,
                ${createHash('sha256').update(key).digest('hex')}, ${scan}::scan_status, 'approved', true, now())
        RETURNING id`);
    };
    const good = await file('room.jpg', 'clean');
    await file('unchecked.jpg', 'pending');
    await file('lost.jpg', 'clean', false);
    const run = await id(tx`
      INSERT INTO ai_runs (user_id, firm_id, capability, provider, model_id, region, prompt_version, input_hash, status,
                           params, output, negative_prompt, consent_version, data_left_india, cost_paise)
      VALUES (${owner}, ${f}, 'plan_edit', 'fake', 'fake-1', 'local', 'p1', ${createHash('sha256').update(mark).digest('hex')}, 'done',
              ${JSON.stringify({ kind: 'k', instruction: mark })}::jsonb, ${JSON.stringify({ said: mark })}::jsonb,
              ${mark}, 'ai-processing-0', false, 12) RETURNING id`);
    return { id: f, owner, designer, file: good, run, mark };
  });
}
const counts = (id: string, sql = temp.sql) =>
  sql.begin(async (tx) => {
    await setSqlScope(tx, { firmIds: [id] });
    return countFirmData(tx, id);
  });
const ask = async (f: Firm, days: number) => {
  await temp.sql`
    INSERT INTO firm_deletions (firm_id, requested_by_user_id, created_at, execute_after)
    VALUES (${f.id}, ${f.owner}, now() - interval '20 days', now() + make_interval(days => ${days}))`;
};
const left = async (f: Firm, sql = temp.sql) =>
  (await sql`SELECT 1 FROM firms WHERE id = ${f.id}`).length;

/** Reads a stored zip by its central directory, as an unzip program does. */
function unzip(zip: Buffer): Map<string, Buffer> {
  const dir = mkdtempSync(join(tmpdir(), 'firm-zip-'));
  try {
    const file = join(dir, 'a.zip');
    writeFileSync(file, zip);
    execFileSync('python3', ['-I', '-m', 'zipfile', '-e', file, join(dir, 'out')]);
    const names = execFileSync('find', ['.', '-type', 'f'], { cwd: join(dir, 'out') })
      .toString()
      .trim()
      .split('\n');
    return new Map(names.map((x) => [x.slice(2), readFileSync(join(dir, 'out', x))]));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

beforeAll(async () => {
  temp = await createTempDatabase();
  db = worker(temp.url);
}, 60_000);
afterAll(async () => {
  await db?.close();
  await temp?.drop();
});

describe("a copy of a firm's data", () => {
  let a: Firm;
  let b: Firm;
  const make = async (f: Firm, forFirm = f.id, maxBytes?: number) => {
    const [row] = await temp.sql<{ id: string }[]>`
      INSERT INTO firm_exports (firm_id, requested_by_user_id) VALUES (${f.id}, ${f.owner}) RETURNING id`;
    const outcome = await runForFirm(
      db.sql,
      { name: FIRM_EXPORT_JOB, data: { export_id: row!.id, firm_id: forFirm } },
      () => runFirmExport({ sql: db.sql, storage: storage.asStorage(), maxBytes }, row!.id),
    );
    return { id: row!.id, outcome };
  };
  beforeAll(async () => {
    a = await firm('ZQALPHA');
    b = await firm('ZQBRAVO');
  });

  it('holds every list and file of the firm, each as its own sum says, and nothing of another', async () => {
    const before = await counts(a.id);
    const { id, outcome } = await make(a);
    expect(outcome).toBe('ready');
    const [row] = await temp.sql<{ storage_key: string; sha256: string; byte_size: string }[]>`
      SELECT storage_key, sha256, byte_size FROM firm_exports WHERE id = ${id}`;
    const zip = storage.objects.get(row!.storage_key)!;
    expect(row!.storage_key.startsWith(`${FIRM_EXPORT_PREFIX}${a.id}/`)).toBe(true);
    expect(createHash('sha256').update(zip).digest('hex')).toBe(row!.sha256);
    const parts = unzip(zip);
    const contents = JSON.parse(parts.get('contents.json')!.toString()) as FirmExportContents;
    // The export row itself is one more than was counted before it was asked for.
    const rows = Object.fromEntries(
      contents.lists.map((l) => [l.file.replace(/^lists\/|\.json$/g, ''), l.rows]),
    );
    expect(rows).toEqual({ ...before, firm_exports: before.firm_exports! + 1 });
    expect(Object.keys(rows).sort()).toEqual(Object.keys(FIRM_DATA).sort());
    for (const p of [...contents.lists, ...contents.files])
      expect(createHash('sha256').update(parts.get(p.file)!).digest('hex'), p.file).toBe(p.sha256);
    for (const l of contents.lists)
      expect(JSON.parse(parts.get(l.file)!.toString()) as unknown[]).toHaveLength(l.rows);
    expect(parts.get(`files/${a.file}.jpg`)!.toString()).toBe('ZQALPHA room.jpg');
    expect(contents.files_not_included.map((f) => f.why).sort()).toEqual([
      'missing',
      'not_checked',
    ]);
    for (const [name, bytes] of parts) expect(bytes.includes('ZQBRAVO'), name).toBe(false);
  });

  it('keeps Hindi, and gives a spreadsheet no formula to run', async () => {
    const [row] = await temp.sql<{ storage_key: string }[]>`
      SELECT storage_key FROM firm_exports WHERE firm_id = ${a.id} AND status = 'ready'`;
    const parts = unzip(storage.objects.get(row!.storage_key)!);
    const csv = parts.get('lists/firm_clients.csv')!.toString();
    expect(csv).toContain('रवि ZQALPHA');
    expect(csv).toContain(`"'=HYPERLINK(""http://x"",""ZQALPHA""), ""said, so"""`);
    expect(parts.get('lists/firm_clients.json')!.toString()).toContain('"=HYPERLINK(');
    const lists = [...parts].filter(([name]) => name.startsWith('lists/'));
    for (const [name, bytes] of lists)
      expect(bytes.toString(), name).not.toMatch(/token_hash|phone_hash|storage_key|made-up\//);
  });

  it('is made only for the firm written on the job, and says when it is too large', async () => {
    expect((await make(b, a.id)).outcome).toBe('skipped');
    await temp.sql`DELETE FROM firm_exports WHERE firm_id = ${b.id}`;
    const big = await make(b, b.id, 30);
    expect(big.outcome).toBe('too_large');
    const [row] = await temp.sql`SELECT status, error_code FROM firm_exports WHERE id = ${big.id}`;
    expect(row).toEqual({ status: 'failed', error_code: 'too_large' });
  });

  it('goes after its days, and one that never finished can be asked for again', async () => {
    await temp.sql`UPDATE firm_exports SET expires_at = now() - interval '1 hour' WHERE status = 'ready'`;
    await temp.sql`INSERT INTO firm_exports (firm_id, created_at) VALUES (${b.id}, now() - interval '2 hours')`;
    const swept = await runForFirm(db.sql, { name: 'file-purge', data: { firm_id: a.id } }, () =>
      runFirmExportSweep(db.sql, storage.asStorage()),
    );
    expect(swept).toMatchObject({ expired: 1, stuck: 0 });
    expect([...storage.objects.keys()].filter((k) => k.startsWith(FIRM_EXPORT_PREFIX))).toEqual([]);
    await runForFirm(db.sql, { name: 'x', data: { firm_id: b.id } }, () =>
      runFirmExportSweep(db.sql, storage.asStorage()),
    );
    expect((await make(b)).outcome).toBe('ready');
  });
});

describe('the words of old AI requests', () => {
  it('are emptied after the days, and purpose, provider, permission and cost stay', async () => {
    const f = await firm('ZQOLD');
    const [fresh] = await temp.sql<{ id: string }[]>`
      INSERT INTO ai_runs (user_id, firm_id, capability, provider, prompt_version, input_hash, status, params,
                           consent_version, data_left_india)
      VALUES (${f.owner}, ${f.id}, 'plan_edit', 'fake', 'p1', ${'e'.repeat(64)}, 'done', '{"instruction":"new"}', '0', false)
      RETURNING id`;
    await temp.sql`UPDATE ai_runs SET created_at = now() - interval '31 days' WHERE id = ${f.run}`;
    await runForFirm(db.sql, { name: 'x', data: { firm_id: f.id } }, () => runAiRetention(db.sql));
    const [old] = await temp.sql`
      SELECT params, output, negative_prompt, capability, provider, cost_paise, permission_id IS NOT NULL AS allowed
        FROM ai_runs WHERE id = ${f.run}`;
    expect(old).toEqual({
      params: { kind: 'k' },
      output: null,
      negative_prompt: null,
      capability: 'plan_edit',
      provider: 'fake',
      cost_paise: 12,
      allowed: true,
    });
    const [kept] = await temp.sql`SELECT params FROM ai_runs WHERE id = ${fresh!.id}`;
    expect(kept).toEqual({ params: { instruction: 'new' } });
  });
});

describe('deletion of a firm', () => {
  it('waits for its day, and does not happen when it was taken back', async () => {
    const early = await firm('ZQEARLY');
    const back = await firm('ZQBACK');
    await ask(early, 3);
    await ask(back, -1);
    await temp.sql`UPDATE firm_deletions SET status = 'cancelled', cancelled_at = now() WHERE firm_id = ${back.id}`;
    expect(await runDeletion(db.sql, storage.asStorage())).toEqual({ erased: 0 });
    expect(await left(early)).toBe(1);
    expect(await left(back)).toBe(1);
  });

  it('takes everything of the firm, leaves a report of numbers, and touches no other firm', async () => {
    const gone = await firm('ZQGONE');
    const other = await firm('ZQOTHER');
    const before = await counts(gone.id);
    const others = await counts(other.id);
    await ask(gone, -1);
    expect(await runDeletion(db.sql, storage.asStorage())).toEqual({ erased: 0, firms: 1 });
    const after = await counts(gone.id);
    expect(Object.entries(after).filter(([, rows]) => rows > 0)).toEqual([['firm_deletions', 1]]);
    expect(await counts(other.id)).toEqual(others);
    const files = await temp.sql`
      SELECT 1 FROM files WHERE storage_key LIKE 'made-up/ZQGONE%' AND deleted_at IS NULL`;
    expect(files).toHaveLength(0);
    const [row] = await temp.sql<
      { report: { counts: { rows: number }[]; files_marked: number; backups_gone_on: null } }[]
    >`SELECT report FROM firm_deletions WHERE firm_id = ${gone.id}`;
    expect(row!.report.files_marked).toBe(3);
    expect(row!.report.backups_gone_on).toBeNull();
    const total = (o: Record<string, number>) => Object.values(o).reduce((x, y) => x + y, 0);
    expect(row!.report.counts.reduce((x, c) => x + c.rows, 0)).toBe(total(before) + 1);
    expect(JSON.stringify(row!.report)).not.toContain('ZQGONE');
    expect(storage.objects.has(`${FIRM_ERASED_PREFIX}${gone.id}`)).toBe(true);
    // The people are still there: a firm's deletion is not theirs.
    expect(
      await temp.sql`SELECT 1 FROM users WHERE id = ${gone.owner} AND deleted_at IS NULL`,
    ).toHaveLength(1);
  });

  it("does not follow from one person closing their account, until they were the firm's last", async () => {
    const f = await firm('ZQSTAFF');
    const close = async (user: string) => {
      await temp.sql`UPDATE users SET status = 'deletion_pending' WHERE id = ${user}`;
      await temp.sql`INSERT INTO data_requests (user_id, kind, status, requested_at, execute_after)
                     VALUES (${user}, 'deletion', 'pending', now() - interval '15 days', now() - interval '1 minute')`;
      await runDeletion(db.sql, storage.asStorage());
    };
    await close(f.owner);
    expect(await left(f)).toBe(1);
    expect((await counts(f.id)).firm_clients).toBe(1);
    const [answer] = await temp.sql`
      SELECT allowed, decided_by_user_id FROM firm_permissions WHERE firm_id = ${f.id}`;
    expect(answer).toEqual({ allowed: true, decided_by_user_id: null });
    await close(f.designer);
    expect(await left(f)).toBe(0);
    expect(storage.objects.has(`${FIRM_ERASED_PREFIX}${f.id}`)).toBe(true);
  });

  it('is done again after a backup from before it is restored, once a person says so', async () => {
    const f = await firm('ZQBACKUP');
    const stays = await firm('ZQSTAYS');
    const url = new URL(temp.url);
    const dump = execFileSync('pg_dump', [temp.url], {
      maxBuffer: 512 * 1024 * 1024,
      encoding: 'utf8',
      // Newer tools than the server (17 and up against 16) write a setting the server does not know.
    }).replace(/^SET transaction_timeout = 0;$/m, '');
    await ask(f, -1);
    expect((await runDeletion(db.sql, storage.asStorage())).firms).toBe(1);

    const name = `tatva_test_restore_${randomUUID().slice(0, 8)}`;
    await temp.sql.unsafe(`CREATE DATABASE ${name}`);
    url.pathname = `/${name}`;
    const restored = createDb({ url: url.toString(), max: 1 });
    const asWorker = worker(url.toString());
    try {
      execFileSync('psql', ['-qX', '-v', 'ON_ERROR_STOP=1', '-d', url.toString()], {
        input: dump,
        stdio: ['pipe', 'ignore', 'pipe'],
      });
      expect(await left(f, restored.sql)).toBe(1);
      const look = await replayFirmErasures(asWorker.sql, storage.asStorage(), { write: false });
      expect(look).toEqual({ found: [f.id], erased: 0 });
      expect(await left(f, restored.sql)).toBe(1);
      const again = await replayFirmErasures(asWorker.sql, storage.asStorage(), { write: true });
      expect(again).toEqual({ found: [f.id], erased: 1 });
      expect(await left(f, restored.sql)).toBe(0);
      expect(await left(stays, restored.sql)).toBe(1);
    } finally {
      await asWorker.close();
      await restored.close();
      await temp.sql.unsafe(`DROP DATABASE ${name} WITH (FORCE)`);
    }
  }, 60_000);
});
