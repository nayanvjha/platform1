import { randomUUID } from 'node:crypto';
import fontkit from '@pdf-lib/fontkit';
import { formatInr, QuoteDocument } from '@tatva/contracts';
import { connectAs, createTempDatabase } from '@tatva/db/testing';
import { printableText } from '@tatva/pdf/text';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { renderEstimatePdf } from '../src/exports/estimate-pdf';
import { estimateFonts, runEstimateExport } from '../src/jobs/estimate-export';
import { MemoryStorage } from './ard-helpers';

/** INT-04 FR-10: the estimate PDF job. TEST FIXTURES only. */
let temp: Awaited<ReturnType<typeof createTempDatabase>>;
const storage = new MemoryStorage();
/** The job runs with the worker's own rights. */
let worker: ReturnType<typeof connectAs>;
let projectId: string;
let userId: string;
let proUserId: string;

const money = (paise: number, display: string) => ({ paise, display });
const nil = money(0, 'Rs\u00a00.00');
const total = money(236_000, 'Rs\u00a02,360.00');
const doc = QuoteDocument.parse({
  title: 'Estimate',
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
    subtotal: money(200_000, 'Rs\u00a02,000.00'),
    discount: nil,
    tax: money(36_000, 'Rs\u00a0360.00'),
    round_off: nil,
    total,
  },
  tax_rows: [],
  fee_options: [],
  milestones: [],
  amount_in_words: 'Rupees two thousand three hundred and sixty only',
  payment_terms: '',
  terms: '',
  payment_instructions: '',
  notes: [
    'Estimate prepared by Former member. Tatva records this document; it does not handle payments.',
  ],
  issues: [],
});

async function request(document: unknown): Promise<string> {
  const [row] = await temp.sql<{ id: string }[]>`
    INSERT INTO project_estimate_exports (project_id, version, requested_by_user_id, document)
    VALUES (${projectId}, 1, ${userId}, ${JSON.stringify(document)}::jsonb) RETURNING id`;
  return row!.id;
}

beforeAll(async () => {
  temp = await createTempDatabase();
  worker = connectAs(temp.url, 'tatva_worker');
  const user = async (phone: string) =>
    (
      await temp.sql<{ id: string }[]>`
        INSERT INTO users (phone, name, status) VALUES (${phone}, 'Neha Jain', 'active') RETURNING id`
    )[0]!.id;
  userId = await user('+919042100001');
  const proUser = await user('+919042100002');
  proUserId = proUser;
  const [pro] = await temp.sql<{ id: string }[]>`
    INSERT INTO professionals (user_id, slug, display_name, primary_category_id)
    SELECT ${proUser}, ${randomUUID()}, 'Ankit Sharma', id FROM categories WHERE slug = 'painters'
    RETURNING id`;
  const [c] = await temp.sql<{ id: string }[]>`
    INSERT INTO conversations (homeowner_user_id, professional_id, status, first_reply_at)
    VALUES (${userId}, ${pro!.id}, 'active', now()) RETURNING id`;
  const [p] = await temp.sql<{ id: string }[]>`
    INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, created_by_user_id)
    VALUES (${c!.id}, ${userId}, ${pro!.id}, 'Flat', ${proUser}) RETURNING id`;
  projectId = p!.id;
  await temp.sql`INSERT INTO project_estimates (project_id, version) VALUES (${projectId}, 1)`;
});
afterAll(async () => {
  await worker?.end();
  await temp?.drop();
});

describe('estimate-export', () => {
  it('draws the estimate, stores a private file and empties the stored document', async () => {
    const id = await request(doc);
    let texts: string[] = [];
    const deps = {
      sql: worker,
      storage,
      onRendered: (r: { texts: string[] }) => (texts = r.texts),
    };
    expect(await runEstimateExport(deps, id)).toBe('ready');
    expect(texts[0]).toBe('Estimate');
    expect(texts).toContain('Total Rs\u00a02,360.00');
    expect(texts).toContain('Business details removed');
    const [row] = await temp.sql<
      { status: string; document: unknown; purpose: string; owner: string }[]
    >`
      SELECT x.status, x.document, f.purpose, f.owner_user_id AS owner
        FROM project_estimate_exports x JOIN files f ON f.id = x.file_id WHERE x.id = ${id}`;
    expect(row).toEqual({
      status: 'ready',
      document: null,
      purpose: 'project_export',
      owner: userId,
    });
    expect(storage.objects.get(`exports/estimates/${id}.pdf`)).toBeDefined();
    expect(await runEstimateExport(deps, id)).toBe('skipped');
    // The file stays between the job's two people: nothing is added to the project's files.
    const [assets] = await temp.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM project_assets`;
    expect(assets!.n).toBe(0);
  });

  it('prints the logo kept at send, and prints without one it cannot use', async () => {
    const png = await sharp({
      create: { width: 600, height: 200, channels: 3, background: { r: 90, g: 70, b: 40 } },
    })
      .png()
      .toBuffer();
    const [file] = await temp.sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status,
                         exif_stripped, moderation_status)
      VALUES (${proUserId}, 'cover', 'logo.png', 'image/png', ${png.byteLength}, 'clean', true,
              'approved') RETURNING id`;
    await temp.sql`UPDATE project_estimates
        SET business_snapshot = ${JSON.stringify({ logo_file_id: file!.id })}::jsonb
      WHERE project_id = ${projectId}`;
    const drawn = async () => {
      let logo: boolean | null = null;
      const id = await request(doc);
      const deps = {
        sql: worker,
        storage,
        onRendered: (r: { logo: boolean }) => (logo = r.logo),
      };
      expect(await runEstimateExport(deps, id)).toBe('ready');
      return logo;
    };
    // Not in storage, then not an image, then a real one.
    expect(await drawn()).toBe(false);
    await storage.write('logo.png', Buffer.from('not an image'));
    expect(await drawn()).toBe(false);
    await storage.write('logo.png', png);
    expect(await drawn()).toBe(true);
    // Someone else's file, or one taken down, is never printed.
    await temp.sql`UPDATE files SET owner_user_id = ${userId} WHERE id = ${file!.id}`;
    expect(await drawn()).toBe(false);
    await temp.sql`UPDATE files SET owner_user_id = ${proUserId}, moderation_status = 'removed'
                    WHERE id = ${file!.id}`;
    expect(await drawn()).toBe(false);
  });

  it('R-07-money: both Latin PDF fonts draw the no-break space after "Rs"', async () => {
    const fonts = estimateFonts();
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    // Money is Latin, so it is only ever drawn with these two (the Devanagari pair takes Hindi runs).
    for (const bytes of [fonts.plex, fonts.plexMedium]) {
      const font = await pdf.embedFont(bytes, { subset: true });
      const drawn = printableText(formatInr(100), new Set(font.getCharacterSet()));
      expect(drawn).toBe('Rs\u00a01.00');
    }
  });

  it('draws Hindi, long names and many rows without losing a line', async () => {
    const line = (n: number) => ({
      line_id: randomUUID(),
      label: `${n}. रसोई की अलमारी`,
      description: 'W'.repeat(200),
      unit: 'sq_ft',
      quantity: 12.5,
      length: 5,
      width: 2.5,
      rate: money(99_99_99_999_00, 'Rs\u00a099,99,99,999.00'),
      discount: nil,
      amount: money(100, 'Rs\u00a012,49,99,99,987.50'),
      tax_treatment: 'taxable',
      tax_rate_percent: 18,
    });
    const long = QuoteDocument.parse({
      ...doc,
      rooms: [
        {
          room: 'रसोई',
          lines: Array.from({ length: 40 }, (_, i) => line(i + 1)),
          total: money(4_000, 'Rs\u00a040.00'),
        },
      ],
      milestones: [{ title: 'Advance', amount: total, percent: 40 }],
    });
    const r = await renderEstimatePdf(long, estimateFonts());
    expect(r.pageCount).toBeGreaterThan(2);
    expect(r.texts).toContain('रसोई');
    for (let n = 1; n <= 40; n += 1)
      expect(r.texts.some((t) => t.startsWith(`${n}. रसोई की अलमारी 12.5 sq ft`))).toBe(true);
    expect(r.texts).toContain('Advance Rs\u00a02,360.00');
    expect(r.texts).toContain('40% of the total');
  });

  it('prints percentages until an option is chosen, then the amounts of that option', async () => {
    const a = randomUUID();
    const b = randomUUID();
    const option = (fee_option_id: string, title: string, stages: number[], sum: number) => ({
      fee_option_id,
      title,
      scope: '',
      deliverables: '',
      exclusions: '',
      fee: money(sum, `F${sum}`),
      tax: nil,
      total: money(sum, `T${sum}`),
      agreed: money(236_000 + sum, `A${sum}`),
      stages: stages.map((n) => money(n, `S${n}`)),
    });
    const quote = {
      ...doc,
      fee_options: [option(a, 'Lite', [40, 60], 100), option(b, 'Full', [80, 120], 100_200)],
      milestones: [
        {
          title: 'Start',
          amount: money(94_400, 'Q1'),
          percent: 40,
          planned_date: '2027-01-12',
        },
        { title: 'Finish', amount: money(141_600, 'Q2'), percent: 60 },
      ],
    };
    const lines = async (over: object) =>
      (await renderEstimatePdf(QuoteDocument.parse({ ...quote, ...over }), estimateFonts())).texts;
    const settled = /\b(Q1|Q2|S\d+)\b/;

    const open = await lines({});
    expect(open).toContain('Amounts depend on the option you choose');
    expect(open).toContain('Planned for 12 Jan 2027');
    expect(open.some((t) => t.startsWith('Agreed total'))).toBe(false);
    expect(open).toEqual(expect.arrayContaining(['Start 40%', 'Finish 60%']));
    expect(open.filter((t) => settled.test(t))).toEqual([]);
    // A document kept before options carried their own stages is still never printed as settled.
    const older = quote.fee_options.map(({ stages: _stages, ...o }) => o);
    expect((await lines({ fee_options: older })).filter((t) => settled.test(t))).toEqual([]);

    const chosen = await lines({ status: 'accepted', chosen_fee_option_id: b });
    expect(chosen).toEqual(
      expect.arrayContaining([
        'Agreed total A100200',
        'Amounts for Full',
        'Start S80',
        'Finish S120',
        `${formatInr(336_000)} is not in any stage yet.`,
      ]),
    );
    expect(chosen).not.toContain('Amounts depend on the option you choose');
  });

  it('marks a request it cannot draw as failed and keeps no document', async () => {
    const id = await request({ title: 'x' });
    await expect(runEstimateExport({ sql: worker, storage }, id)).rejects.toThrow();
    const [row] = await temp.sql<{ status: string; error_code: string; document: unknown }[]>`
      SELECT status, error_code, document FROM project_estimate_exports WHERE id = ${id}`;
    expect(row).toEqual({ status: 'failed', error_code: 'render', document: null });
  });
});
