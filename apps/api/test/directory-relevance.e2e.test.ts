import { DirectoryList, ProfessionalCount } from '@tatva/contracts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error a plain script with no types; the staging run uses the same judgement.
import * as script from '../../../scripts/qa/search-relevance.mjs';
import { createHarness, type Harness } from './harness';
import { portfolioKit } from './portfolio';

/**
 * QA-04 AC-4 (MK-4): the 20 scripted queries against a directory big enough to fill ten places.
 * Staging holds too few profiles for that, so this seeds, for each query, ten profiles that meet it
 * and one for each hard filter that misses only that filter. Each answer is judged against the
 * profiles' stored records by the same script that reads staging. TEST FIXTURES only.
 */
interface Query {
  say: string;
  body: {
    category?: string;
    locality?: string[];
    budget_band?: string;
    languages?: string[];
    years_min?: number;
  };
}
const QUERIES = JSON.parse(
  readFileSync(join(__dirname, '../../../scripts/qa/fixtures/search-queries.json'), 'utf8'),
) as Query[];

const { judge, unmet } = script as {
  unmet: (profile: object, body: object) => string[];
  judge: (
    query: Query,
    cards: object[],
    all: object[],
  ) => { bad: string[]; hard: number; place: number };
};

let h: Harness;
let profiles: ({ id: string } & Record<string, unknown>)[] = [];
const server = () => h.app.getHttpServer();
const dir = (body: object) => request(server()).post('/api/v1/professionals/directory').send(body);

interface Seed {
  category: string;
  locality: string;
  budget: string;
  language: string;
  years: number;
}
const BANDS = ['under_5l', '5_to_15l', '15_to_40l'];

/** A profile that meets the query, and one copy of it for each filter, missing only that filter. */
function seeds(q: Query['body']): { meets: Seed; misses: Seed[] } {
  const meets: Seed = {
    category: q.category ?? 'carpenters',
    locality: q.locality?.[0] ?? 'sector-56',
    budget: q.budget_band ?? '40l_plus',
    language: q.languages?.[0] ?? 'ta',
    years: q.years_min ?? 2,
  };
  const misses: Seed[] = [];
  if (q.category)
    misses.push({ ...meets, category: q.category === 'painters' ? 'plumbers' : 'painters' });
  if (q.locality)
    misses.push({
      ...meets,
      locality: ['sector-49', 'sector-50', 'sector-45'].find((l) => !q.locality!.includes(l))!,
    });
  if (q.budget_band) misses.push({ ...meets, budget: BANDS.find((b) => b !== q.budget_band)! });
  if (q.languages) misses.push({ ...meets, language: 'mr' });
  if (q.years_min) misses.push({ ...meets, years: q.years_min - 1 });
  return { meets, misses };
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 6 });
  await h.db.sql`
    INSERT INTO settings (key, value, description)
    VALUES ('features.mvx_directory_v2', '{"enabled":true}'::jsonb, 'test')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
  const template = await portfolioKit(h, '9772').professional('TEST Template Studio');

  const rows = QUERIES.flatMap((q) => {
    const { meets, misses } = seeds(q.body);
    return [...Array.from({ length: 10 }, () => meets), ...misses];
  });
  const columns = async (table: string) =>
    (
      await h.db.sql<{ c: string }[]>`
        SELECT quote_ident(column_name) AS c FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = ${table} AND is_generated = 'NEVER'
         ORDER BY ordinal_position`
    ).map((x) => x.c);
  const copy = async (table: string, id: string, change: object) => {
    const cols = await columns(table);
    await h.db.sql.unsafe(
      `INSERT INTO ${table} (${cols.join(', ')})
       SELECT ${cols.map((c) => `r.${c}`).join(', ')} FROM ${table} o
        CROSS JOIN LATERAL jsonb_populate_record(NULL::${table}, to_jsonb(o) || $1::text::jsonb) r
        WHERE o.id = $2`,
      [JSON.stringify(change), id],
    );
  };
  for (const [n, s] of rows.entries()) {
    const userId = `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const proId = `11111111-0000-4000-8000-${String(n).padStart(12, '0')}`;
    await copy('users', template.userId, {
      id: userId,
      phone: `+9170${String(n).padStart(8, '0')}`,
    });
    const [cat] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM categories WHERE slug = ${s.category}`;
    await copy('professionals', template.proId, {
      id: proId,
      user_id: userId,
      slug: `test-relevance-${n}`,
      display_name: `TEST Relevance ${n}`,
      primary_category_id: cat!.id,
      verification_status: 'verified',
      verified_at: '2026-08-01T00:00:00Z',
      years_experience: s.years,
      budget_bands: [s.budget],
      languages: [s.language],
      // An architect is shown as one only after staff have checked the COA registration.
      ...(s.category === 'architects'
        ? { coa_registration_no: 'CA/2019/12345', coa_checked_at: '2026-08-01T00:00:00Z' }
        : {}),
    });
    await h.db.sql`
      INSERT INTO professional_localities (professional_id, locality_id)
      SELECT ${proId}, id FROM localities WHERE slug = ${s.locality}`;
  }
  // What each profile's own records say, read back from the database.
  profiles = await h.db.sql`
    SELECT p.id, c.slug AS pc, '{}'::text[] AS cs,
           coalesce((SELECT array_agg(l.slug) FROM professional_localities pl
                       JOIN localities l ON l.id = pl.locality_id
                      WHERE pl.professional_id = p.id), '{}') AS ls,
           p.budget_bands AS bb, p.languages AS lg, p.years_experience AS years,
           p.verification_status = 'verified' AS listed
      FROM professionals p JOIN categories c ON c.id = p.primary_category_id`;
});
afterAll(async () => {
  await h?.close();
});

describe('QA-04 MK-4: the 20 scripted queries', () => {
  it('has twenty queries', () => expect(QUERIES).toHaveLength(20));

  it.each(QUERIES.map((q) => [q.say, q] as const))('%s', async (_say, q) => {
    await h.valkey.flushdb();
    const matching = profiles.filter((p) => p['listed'] && unmet(p, q.body).length === 0);
    // Every query has ten to show and, for each filter, someone to leave out.
    expect(matching.length).toBeGreaterThanOrEqual(10);
    for (const miss of Object.keys(q.body))
      expect(profiles.some((p) => unmet(p, q.body).join() === miss)).toBe(true);
    const cards = DirectoryList.parse((await dir({ ...q.body, limit: 20 }).expect(200)).body).data;
    const top = cards.slice(0, 10);
    const result = judge(q, top, profiles);
    expect(result.bad).toEqual([]);
    expect([top.length, result.hard, result.place]).toEqual([10, 10, 10]);
    // Nobody who misses a filter is counted anywhere in the answer, not only in the first ten.
    const count = ProfessionalCount.parse(
      (await dir({ ...q.body, count_only: true }).expect(200)).body,
    );
    expect(count.count).toBe(matching.length);
  });
});
