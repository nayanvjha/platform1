import { SearchParseResult, StudioSuggestList } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * PT-06 search v2, part 1: a scope on search by sentence. The scope's chips come by code from word
 * lists (Tatva AI off here, so the words-only answer is what a member without consent gets: FR-6);
 * older clients that send no scope get exactly the answer they had; the switch hides it all; the
 * Cities group joins the suggestions only with a scope. TEST FIXTURES only.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let member: { token: string; userId: string };

const set = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const parse = (body: object) =>
  request(k.server()).post('/api/v1/search/parse').set(bearer(member.token)).send(body);
const read = async (body: object) => SearchParseResult.parse((await parse(body).expect(200)).body);
const suggest = (query: string) =>
  request(k.server()).get(`/api/v1/studio/search/suggest?${query}`).set(bearer(member.token));

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  k = conversationKit(h, '9252');
  await h.db.sql`UPDATE styles SET status = 'active' WHERE slug IN ('japandi', 'minimal')`;
  await h.db.sql`UPDATE categories SET status = 'active' WHERE slug = 'interior-designers'`;
  member = await k.homeowner('Search Member', 'homeowner');
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  for (const f of ['canvas', 'studio', 'smc_nl_search', 'smc_search_suggest', 'mvx_search_v2'])
    await set(`features.${f}`, { enabled: true });
  await set('features.ai', { enabled: false });
  await h.valkey.flushdb();
});

describe('PT-06 scope on POST /search/parse', () => {
  it('reads the professional keys from a sentence, with the budget words kept', async () => {
    const r = await read({
      q: 'japandi interior designer under 8 lakh speaks Marathi',
      surface: 'ideas',
      scope: 'professionals',
    });
    const keys = (r.scope_chips ?? []).map((c) => `${c.key}:${c.value}`);
    expect(keys).toEqual(
      expect.arrayContaining(['style:japandi', 'budget_band:5_to_15l', 'language:mr']),
    );
    expect(r.scope_chips?.find((c) => c.key === 'budget_band')?.words).toBe('under 8 lakh');
    // Tatva AI is off: the word lists answered, and that is never an error (FR-6).
    expect(r.mode).toBe('words_only');
  });

  it('maps a Hindi budget phrase to a band (AC-7)', async () => {
    const r = await read({
      q: 'kitchen 8 lakh ke andar',
      surface: 'ideas',
      scope: 'professionals',
    });
    expect(r.scope_chips?.find((c) => c.key === 'budget_band')).toMatchObject({
      value: '5_to_15l',
      words: '8 lakh ke andar',
    });
    expect(r.scope_not_used).toContain('Kitchen');
  });

  it('says the words an Ideas budget band came from (FR-7)', async () => {
    await set('search.budget_words', {
      essential: ['basic'],
      comfort: ['mid range'],
      premium: ['high end'],
      luxury: ['lavish'],
    });
    const r = await read({ q: 'a high end kitchen', surface: 'ideas', scope: 'ideas' });
    expect(r.scope_chips?.find((c) => c.key === 'budget')).toMatchObject({
      value: 'premium',
      words: 'high end',
    });
  });

  it('keeps boards to rooms, styles, colours and materials', async () => {
    const r = await read({ q: 'japandi kitchen', surface: 'ideas', scope: 'boards' });
    expect((r.scope_chips ?? []).map((c) => c.key).sort()).toEqual(['room', 'style']);
  });

  it('an older client that sends no scope gets no new key', async () => {
    const r = await parse({ q: 'japandi kitchen', surface: 'ideas' }).expect(200);
    expect(r.body).not.toHaveProperty('scope_chips');
    expect(r.body).not.toHaveProperty('scope_not_used');
  });

  it('with the switch off, a scope is ignored and the answer is the old one', async () => {
    await set('features.mvx_search_v2', { enabled: false });
    const r = await parse({
      q: 'japandi kitchen',
      surface: 'ideas',
      scope: 'professionals',
    }).expect(200);
    expect(r.body).not.toHaveProperty('scope_chips');
  });

  it('a six-digit run is refused by search text itself, scope or not (400)', async () => {
    await parse({ q: 'architect 411001', surface: 'ideas', scope: 'professionals' }).expect(400);
  });

  it('refuses an unknown scope (400)', async () => {
    await parse({ q: 'japandi kitchen', surface: 'ideas', scope: 'people' }).expect(400);
  });
});

describe('PT-06 Cities group on GET /studio/search/suggest', () => {
  it('adds matching cities only with a scope and the switch on', async () => {
    const [c] = await h.db.sql<{ slug: string }[]>`
      SELECT city_slug AS slug FROM localities WHERE active ORDER BY city_slug LIMIT 1`;
    const q = c!.slug.slice(0, 3);
    const plain = await suggest(`q=${q}`).expect(200);
    expect(plain.body).not.toHaveProperty('cities');
    const scoped = StudioSuggestList.parse(
      (await suggest(`q=${q}&scope=professionals`).expect(200)).body,
    );
    expect((scoped.cities ?? []).map((x) => x.slug)).toContain(c!.slug);
    // Ideas can be filtered only by a city that has ideas: none here, so none is offered.
    const ideas = StudioSuggestList.parse((await suggest(`q=${q}&scope=ideas`).expect(200)).body);
    expect(ideas.cities).toEqual([]);
    const boards = await suggest(`q=${q}&scope=boards`).expect(200);
    expect(boards.body).not.toHaveProperty('cities');
    await set('features.mvx_search_v2', { enabled: false });
    const off = await suggest(`q=${q}&scope=professionals`).expect(200);
    expect(off.body).not.toHaveProperty('cities');
  });
});
