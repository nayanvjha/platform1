import { createHash, randomUUID } from 'node:crypto';
import { AiRegistry, FakeAdapter } from '@tatva/ai';
import { createDb, firmStamped, type DbHandle } from '@tatva/db';
import { createTempDatabase } from '@tatva/db/testing';
import { ESTIMATE_EXPORT_JOB } from '@tatva/contracts';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runAiJob } from '../src/ai/run';
import { EVERY_FIRM_JOBS, jobScope, runForFirm } from '../src/firm-jobs';
import { runEstimateExport } from '../src/jobs/estimate-export';
import { FILE_PURGE_JOB } from '../src/media/purge-files';
import { MemoryStorage } from './ard-helpers';

/**
 * Background jobs work for the firm written on them and no other. Two made-up firms, the
 * worker's own database rights, no real storage and no model.
 */
let temp: Awaited<ReturnType<typeof createTempDatabase>>;
let db: DbHandle;
const storage = new MemoryStorage();
interface Side {
  mark: string;
  firm: string;
  job: string;
  file: string;
  run: string;
}
let a: Side;
let b: Side;

const money = (paise: number) => ({ paise, display: `Rs\u00a0${paise / 100}.00` });
const quote = (mark: string) => ({
  title: `Estimate ${mark}`,
  version: 1,
  status: 'sent',
  quote_number: 'QT/2026-27/0001',
  sent_on: '2026-12-22',
  valid_until: '2027-01-21',
  expired: false,
  business: null,
  business_note: 'Business details removed',
  rooms: [],
  totals: {
    subtotal: money(200_000),
    discount: money(0),
    tax: money(36_000),
    round_off: money(0),
    total: money(236_000),
  },
  tax_rows: [],
  fee_options: [],
  milestones: [],
  amount_in_words: 'Rupees two thousand three hundred and sixty only',
  payment_terms: '',
  terms: '',
  payment_instructions: '',
  notes: [],
  issues: [],
});

async function side(mark: string, digit: string): Promise<Side> {
  const png = await sharp({
    create: { width: 1536, height: 1024, channels: 3, background: '#d8d2c6' },
  })
    .jpeg()
    .toBuffer();
  const key = `made-up/${mark}.jpg`;
  storage.objects.set(key, png);
  return temp.sql.begin(async (tx) => {
    const id = async (q: PromiseLike<{ id?: string }[]>) => (await q)[0]!.id!;
    const owner = await id(tx`
      INSERT INTO users (phone, name, status, active_role)
      VALUES (${`+91904170000${digit}`}, 'Asha Owner', 'active', 'homeowner') RETURNING id`);
    const firm = await id(tx`
      INSERT INTO firms (business_name, created_by_user_id) VALUES (${`Asha ${mark}`}, ${owner}) RETURNING id`);
    await tx`INSERT INTO firm_members (firm_id, user_id, role, status) VALUES (${firm}, ${owner}, 'owner', 'active')`;
    await tx`INSERT INTO firm_permissions (firm_id, purpose, allowed, wording_version, decided_by_user_id)
             VALUES (${firm}, 'ai', true, 'draft-1', ${owner})`;
    const client = await id(tx`
      INSERT INTO firm_clients (firm_id, name, note) VALUES (${firm}, ${mark}, '') RETURNING id`);
    const job = await id(tx`
      INSERT INTO projects (kind, firm_id, firm_client_id, title, status, created_by_user_id)
      VALUES ('external', ${firm}, ${client}, ${mark}, 'proposed', ${owner}) RETURNING id`);
    await tx`INSERT INTO project_estimates (project_id, version) VALUES (${job}, 1)`;
    const file = await id(tx`
      INSERT INTO files (owner_user_id, firm_id, purpose, visibility, storage_key, mime, size_bytes, width, height,
                         sha256, variants, scan_status, moderation_status, exif_stripped, upload_completed_at)
      VALUES (${owner}, ${firm}, 'ai_input', 'private', ${key}, 'image/jpeg', ${png.length}, 1536, 1024,
              ${createHash('sha256').update(mark).digest('hex')}, ${JSON.stringify({ display: key })}::jsonb,
              'clean', 'approved', true, now()) RETURNING id`);
    const source = {
      plan_id: randomUUID(),
      plan_version: 1,
      spec_hashes: [digit.repeat(64)],
      camera_hash: digit.repeat(64),
      render_sha256: digit.repeat(64),
      line_ref_sha256: digit.repeat(64),
      width_px: 1536,
      height_px: 1024,
      fov_deg: 45,
    };
    const run = await id(tx`
      INSERT INTO ai_runs (user_id, firm_id, capability, provider, model_id, region, prompt_version, input_hash,
                           input_file_ids, params, consent_version, data_left_india)
      VALUES (${owner}, ${firm}, 'plan_render', 'fake', 'fake-image-1', 'local', 'picture.p1', ${digit.repeat(64)},
              ${`{${file}}`}::uuid[],
              ${JSON.stringify({ kind: 'plan_picture', concepts: 1, instruction: mark, source })}::jsonb,
              'ai-processing-0', false) RETURNING id`);
    return { mark, firm, job, file, run };
  });
}

const exportOf = async (s: Side) =>
  (
    await temp.sql<{ id: string }[]>`
      INSERT INTO project_estimate_exports (project_id, version, requested_by_user_id, document)
      SELECT id, 1, created_by_user_id, ${JSON.stringify(quote(s.mark))}::jsonb
        FROM projects WHERE id = ${s.job} RETURNING id`
  )[0]!.id;
const statusOf = async (id: string) =>
  (
    await temp.sql<{ status: string; key: string | null; firm: string | null }[]>`
      SELECT x.status, f.storage_key AS key, f.firm_id AS firm
        FROM project_estimate_exports x LEFT JOIN files f ON f.id = x.file_id WHERE x.id = ${id}`
  )[0]!;
const printed = (id: string, firm: string | undefined, store = storage, final = true) =>
  runForFirm(
    db.sql,
    { name: ESTIMATE_EXPORT_JOB, data: { export_id: id, ...(firm ? { firm_id: firm } : {}) } },
    () => runEstimateExport({ sql: db.sql, storage: store }, id, { final }),
  );

beforeAll(async () => {
  temp = await createTempDatabase();
  a = await side('ZQALPHA', '1');
  b = await side('ZQBRAVO', '2');
  db = createDb({ url: `${temp.url}?role=tatva_worker`, max: 2, scope: jobScope });
}, 60_000);
afterAll(async () => {
  await db?.close();
  await temp?.drop();
});

describe('a job works for the firm written on it', () => {
  it('prints a quote only when the job and the quote are of one firm', async () => {
    const id = await exportOf(b);
    expect(await printed(id, a.firm)).toBe('skipped');
    expect(await printed(id, undefined)).toBe('skipped');
    expect(await statusOf(id)).toEqual({ status: 'queued', key: null, firm: null });
    expect(await printed(id, b.firm)).toBe('ready');
    const key = `exports/estimates/firms/${b.firm}/${id}.pdf`;
    expect(await statusOf(id)).toEqual({ status: 'ready', key, firm: b.firm });
    expect([...storage.objects.keys()].filter((k) => k.includes(a.firm))).toEqual([]);
  });

  it('keeps its firm when it is tried again', async () => {
    const id = await exportOf(a);
    const broken = new MemoryStorage();
    broken.write = () => Promise.reject(new Error('storage unavailable'));
    await expect(printed(id, a.firm, broken, false)).rejects.toThrow('storage unavailable');
    expect(await printed(id, b.firm)).toBe('skipped');
    expect(await printed(id, a.firm)).toBe('ready');
    expect(await statusOf(id)).toMatchObject({ firm: a.firm });
  });

  it('prints for both firms at once, each file in its own folder', async () => {
    const jobs: { s: Side; id: string }[] = [];
    for (let round = 0; round < 6; round++) {
      const pair = await Promise.all([a, b].map(async (s) => ({ s, id: await exportOf(s) })));
      await Promise.all(pair.map((j) => printed(j.id, j.s.firm)));
      jobs.push(...pair);
    }
    for (const j of jobs)
      expect(await statusOf(j.id)).toEqual({
        status: 'ready',
        key: `exports/estimates/firms/${j.s.firm}/${j.id}.pdf`,
        firm: j.s.firm,
      });
  });

  it("asks a model with one firm's picture only, and never for the wrong firm", async () => {
    const asked: string[] = [];
    const adapter = new FakeAdapter();
    const edit = adapter.editImage.bind(adapter);
    adapter.editImage = (req) => {
      asked.push(JSON.stringify(req));
      return edit(req);
    };
    const deps = {
      sql: db.sql,
      storage: storage.asStorage(),
      registry: new AiRegistry([adapter]),
      log: { info: vi.fn(), warn: vi.fn() },
      sleep: () => Promise.resolve(),
      allowTestHooks: true,
    };
    const go = (s: Side, firm?: string) =>
      runForFirm(
        db.sql,
        { name: 'ai', data: { run_id: s.run, ...(firm ? { firm_id: firm } : {}) } },
        () => runAiJob(deps, s.run),
      ).catch(() => undefined);
    await go(b, a.firm);
    await go(b);
    expect(asked).toEqual([]);
    await go(a, a.firm);
    await go(b, b.firm);
    expect(asked).toHaveLength(2);
    expect(asked[0]).toContain(a.mark);
    expect(asked[1]).toContain(b.mark);
    for (const q of asked) expect(q.includes(a.mark) && q.includes(b.mark)).toBe(false);
  });
});

describe('jobs that name no firm', () => {
  it('see no row of any firm, except the sweeps that must', async () => {
    const files = () =>
      db.sql<{ id: string }[]>`SELECT id FROM files WHERE id IN ${db.sql([a.file, b.file])}`;
    expect(await runForFirm(db.sql, { name: 'anything', data: {} }, files)).toHaveLength(0);
    expect(await files()).toHaveLength(0);
    expect(await runForFirm(db.sql, { name: FILE_PURGE_JOB, data: {} }, files)).toHaveLength(2);
    expect(EVERY_FIRM_JOBS.size).toBe(9);
  });

  it('refuses a job whose firm is not an id', async () => {
    for (const firm_id of ['', `${a.firm},${b.firm}`, 7, null])
      await expect(
        runForFirm(db.sql, { name: 'x', data: { firm_id } }, () => Promise.resolve('ran')),
      ).rejects.toThrow('job names no valid firm');
  });

  it('puts the firm of the running work on every job it queues', async () => {
    const add = vi.fn();
    const queue = firmStamped({ add, addBulk: vi.fn() }, jobScope);
    await runForFirm(db.sql, { name: 'x', data: { firm_id: a.firm } }, async () => {
      queue.add('next', { run_id: a.run });
      return Promise.resolve();
    });
    queue.add('next', { run_id: a.run });
    expect(add.mock.calls.map((c) => c[1] as unknown)).toEqual([
      { run_id: a.run, firm_id: a.firm },
      { run_id: a.run },
    ]);
  });
});
