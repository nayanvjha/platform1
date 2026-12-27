import { randomUUID } from 'node:crypto';
import { CLIENT_FEATURE, EnquiryLook, HEADER, LookResults } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';
import { setWebSignin, webSignIn, webWrite } from './web-member';

/**
 * INT-03 `POST /professionals/for-look`: city and trade filter, style and budget only order, every
 * reason is a recorded fact, blocked and hidden professionals never appear, and a board is read
 * only by the people on it. TEST FIXTURES only, in a city no other test uses.
 */
let h: Harness;
let styleId: string;
let styleName: string;
let imageId: string;
let boardId: string;
type Key = 'styled' | 'plain' | 'budget' | 'elsewhere';
const pros = {} as Record<Key, { id: string; slug: string; userId: string }>;
let viewer: { token: string; userId: string };
let other: { token: string; userId: string };
const server = () => h.app.getHttpServer();
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const look = (body: object, token?: string) => {
  const req = request(server()).post('/api/v1/professionals/for-look');
  if (token) req.set(bearer(token));
  return req.send(body);
};
const base = { trade: 'carpenters', city: 'testlook-city' };
const read = async (body: object, token?: string) =>
  LookResults.parse((await look(body, token).expect(200)).body);
const order = (r: LookResults) => r.results.map((x) => x.card.slug);

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 14 });
  const member = memberFactory(h, '92361');
  const [cat] = await h.db.sql<
    { id: string }[]
  >`SELECT id FROM categories WHERE slug = 'carpenters'`;
  const [style] = await h.db.sql<
    { id: string; name: string }[]
  >`SELECT id, name FROM styles ORDER BY slug LIMIT 1`;
  styleId = style!.id;
  styleName = style!.name;
  const [area] = await h.db.sql<{ id: string }[]>`
    INSERT INTO localities (city_slug, slug, name) VALUES ('testlook-city', 'testlook-area', 'TEST Area')
    ON CONFLICT (city_slug, slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`;
  for (const k of ['styled', 'plain', 'budget', 'elsewhere'] as const) {
    const m = await member(`TEST Look Pro ${k}`);
    await request(server())
      .post('/api/v1/professionals/me')
      .set(bearer(m.token))
      .send({ primary_category_id: cat!.id })
      .expect(201);
    const [row] = await h.db.sql<{ id: string; slug: string }[]>`
      SELECT id, slug FROM professionals WHERE user_id = ${m.userId}`;
    pros[k] = { ...row!, userId: m.userId };
    await h.db.sql`UPDATE professionals SET verification_status = 'verified', verified_at = now()
                    WHERE id = ${row!.id}`;
    if (k !== 'elsewhere')
      await h.db.sql`INSERT INTO professional_localities (professional_id, locality_id)
                     VALUES (${row!.id}, ${area!.id})`;
  }
  await h.db.sql`UPDATE professionals SET budget_bands = '{5_to_15l}' WHERE id = ${pros.budget.id}`;
  const [work] = await h.db.sql<{ id: string }[]>`
    INSERT INTO portfolio_projects (professional_id, title, category_id, status,
                                    rights_confirmed_at, published_at)
    VALUES (${pros.styled.id}, 'Look work', ${cat!.id}, 'published', now(), now()) RETURNING id`;
  const [file] = await h.db.sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, variants,
                       scan_status, moderation_status, exif_stripped)
    VALUES (${pros.styled.userId}, 'portfolio', 'incoming/int-03', 'image/jpeg', 1000,
            '{"display":"v/int-03-d","thumb":"v/int-03-t"}', 'clean', 'approved', true)
    RETURNING id`;
  const [image] = await h.db.sql<{ id: string }[]>`
    INSERT INTO portfolio_images (project_id, file_id, sort_order)
    VALUES (${work!.id}, ${file!.id}, 1) RETURNING id`;
  imageId = image!.id;
  await h.db.sql`INSERT INTO portfolio_project_styles (project_id, style_id)
                 VALUES (${work!.id}, ${styleId})`;
  viewer = await member('TEST Look Viewer', 'homeowner');
  other = await member('TEST Look Other', 'homeowner');
  const [board] = await h.db.sql<{ id: string }[]>`
    INSERT INTO boards (owner_user_id, name) VALUES (${viewer.userId}, 'Look') RETURNING id`;
  boardId = board!.id;
  await h.db.sql`INSERT INTO board_items (board_id, kind, portfolio_image_id, added_by_user_id)
                 VALUES (${boardId}, 'idea', ${imageId}, ${viewer.userId})`;
  await setting('features.boards', { enabled: true });
  await setting('features.mvx_look_search', { enabled: true });
});

afterAll(async () => {
  if (h) await setting('features.mvx_look_search', { enabled: false });
  await h?.close();
});

describe('INT-03 professionals for a look', () => {
  it('is 404 while the switch is off', async () => {
    await setting('features.mvx_look_search', { enabled: false });
    await look(base).expect(404);
    await setting('features.mvx_look_search', { enabled: true });
  });

  it('reads the board styles, filters by city and trade, and orders without excluding', async () => {
    const res = await read({ ...base, board_id: boardId, budget_band: '5_to_15l' }, viewer.token);
    expect(res.applied.styles.map((s) => s.id)).toEqual([styleId]);
    expect(order(res)).toEqual([pros.styled.slug, pros.budget.slug, pros.plain.slug]);
    expect(res.total).toBe(3);
    expect(res.unmatched).toEqual([]);
    expect(res.results[0]!.photos).toHaveLength(1);
    expect(res.results[0]!.reasons).toEqual([
      `Portfolio has 1 project tagged ${styleName}`,
      'Works in Testlook City',
      'Carpenter is their main trade',
    ]);
    // Only what is recorded: no style or budget claim for someone who has neither.
    expect(res.results[2]!.reasons).toEqual([
      'Works in Testlook City',
      'Carpenter is their main trade',
    ]);
    expect(res.results[1]!.reasons).toContain('Takes 5 to 15 lakh rupees projects');
    expect(res.sorted_by).toContain('No one pays to appear higher.');
  });

  it('leaves a photo the member reported out of the strip and off the card (PT-10 FR-3)', async () => {
    const seen = async (token?: string) => {
      const res = await read({ ...base, style_ids: [styleId] }, token);
      const r = res.results.find((x) => x.card.slug === pros.styled.slug)!;
      return [r.photos.length, r.card.cover !== null];
    };
    expect(await seen(other.token)).toEqual([1, true]);
    await h.db.sql`INSERT INTO reports (reporter_user_id, target_type, target_id, reason)
                   VALUES (${other.userId}, 'portfolio_image', ${imageId}, 'spam')`;
    try {
      expect(await seen(other.token)).toEqual([0, false]);
      expect(await seen(viewer.token)).toEqual([1, true]);
      expect(await seen()).toEqual([1, true]);
    } finally {
      await h.db.sql`DELETE FROM reports WHERE reporter_user_id = ${other.userId}`;
    }
  });

  describe('too few people in the city (FR-8)', () => {
    const near = { [HEADER.clientFeatures]: CLIENT_FEATURE.lookNearby };
    const wide = async (body: object, headers: Record<string, string> = near) => {
      const res = await look(body).set(headers).expect(200);
      return LookResults.parse(res.body);
    };
    const place = async (city: string, who: string) => {
      const [l] = await h.db.sql<{ id: string }[]>`
        INSERT INTO localities (city_slug, slug, name) VALUES (${city}, 'testlook-near', 'TEST Near')
        ON CONFLICT (city_slug, slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`;
      await h.db.sql`INSERT INTO professional_localities (professional_id, locality_id)
                     VALUES (${who}, ${l!.id}) ON CONFLICT DO NOTHING`;
    };
    beforeAll(async () => {
      await place('howrah', pros.plain.id);
      await place('kolkata', pros.styled.id);
      await place('kolkata', pros.budget.id);
    });
    afterAll(async () => {
      await h.db.sql`DELETE FROM professional_localities WHERE locality_id IN
                       (SELECT id FROM localities WHERE slug = 'testlook-near')`;
      await h.db.sql`DELETE FROM localities WHERE slug = 'testlook-near'`;
    });

    it('adds the nearby cities after the city itself, says so and names them', async () => {
      const res = await wide({ trade: 'carpenters', city: 'howrah' });
      expect(res.widened).toEqual({ cities: [{ slug: 'kolkata', name: 'Kolkata' }] });
      expect(res.total).toBe(3);
      expect(res.sorted_by).toContain('people in Howrah first, then style match');
      expect(order(res)[0]).toBe(pros.plain.slug);
      expect(res.results[0]!.reasons).toContain('Works in Howrah');
      for (const r of res.results.slice(1)) {
        expect(r.reasons).toContain('Works in Kolkata');
        expect(r.reasons).not.toContain('Works in Howrah');
      }
    });

    it('pages the widened answer without losing anybody', async () => {
      const seen: string[] = [];
      for (let offset = 0; offset < 3; offset += 1) {
        const page = await wide({ trade: 'carpenters', city: 'howrah', limit: 1, offset });
        expect(page.widened).toBeDefined();
        expect(page.next_offset).toBe(offset < 2 ? offset + 1 : null);
        seen.push(...order(page));
      }
      expect(new Set(seen).size).toBe(3);
    });

    it('stays silent when nobody was added, when enough people match, and for an older app', async () => {
      // Three work here, so nothing is widened; the made-up city has no neighbours either.
      expect((await wide(base)).widened).toBeUndefined();
      const none = await wide({ trade: 'carpenters', city: 'navi-mumbai' });
      expect([none.total, none.widened]).toEqual([0, undefined]);
      const old = await wide({ trade: 'carpenters', city: 'howrah' }, {});
      expect([old.total, old.widened]).toEqual([1, undefined]);
    });
  });

  it('says what nobody matched, and shows nobody when city and trade fit no one', async () => {
    const [unused] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM styles WHERE id <> ${styleId} ORDER BY slug LIMIT 1`;
    const loose = await read({ ...base, style_ids: [unused!.id], budget_band: '40l_plus' });
    expect(loose.results).toHaveLength(3);
    expect(loose.unmatched).toEqual(['style', 'budget_band']);
    const none = await read({ ...base, city: 'testlook-nowhere' });
    expect(none).toMatchObject({ results: [], total: 0, unmatched: [] });
  });

  it('suggests nobody for a look with no style left to fit', async () => {
    for (const body of [{ style_ids: [] }, { board_id: boardId, style_ids: [] }]) {
      const res = await read({ ...base, ...body }, viewer.token);
      expect(res).toMatchObject({ results: [], total: 0, unmatched: [] });
    }
  });

  it('pages past the first answer and offers only cities that have someone', async () => {
    const first = await read({ ...base, board_id: boardId, limit: 2 }, viewer.token);
    expect(first.next_offset).toBe(2);
    expect(first.cities.map((c) => c.slug)).toContain('testlook-city');
    expect(first.look_image?.image_id).toBe(imageId);
    const second = await read({ ...base, board_id: boardId, limit: 2, offset: 2 }, viewer.token);
    expect(second.total).toBe(first.total);
    expect(second.unmatched).toEqual(first.unmatched);
    const all = await read({ ...base, board_id: boardId }, viewer.token);
    expect([...order(first), ...order(second)]).toEqual(order(all).slice(0, 4));
    expect(all.next_offset).toBeNull();
  });

  it('a signed-in website visitor has blocked pairs hidden, with the CSRF check', async () => {
    await setWebSignin(h, true);
    const web = await webSignIn(h, '+919236199001');
    await setting('features.mvx_directory_v2', { enabled: true });
    const listed = async () => {
      const look = await webWrite(h, web, 'post', '/api/v1/professionals/for-look')
        .send(base)
        .expect(200);
      const dir = await webWrite(h, web, 'post', '/api/v1/professionals/directory')
        .send({ category: 'carpenters', locality: ['testlook-area'] })
        .expect(200);
      return [
        order(LookResults.parse(look.body)),
        (dir.body as { data: { slug: string }[] }).data.map((x) => x.slug),
      ];
    };
    for (const slugs of await listed()) expect(slugs).toContain(pros.plain.slug);
    await h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id)
                   VALUES (${pros.plain.userId}, ${web.userId})`;
    for (const slugs of await listed()) expect(slugs).not.toContain(pros.plain.slug);
    await request(server())
      .post('/api/v1/professionals/for-look')
      .set('Cookie', web.cookie)
      .set('Origin', 'https://elsewhere.example')
      .send(base)
      .expect(403);
    await h.db.sql`DELETE FROM blocks WHERE blocked_user_id = ${web.userId}`;
    await setWebSignin(h, false);
    await setting('features.mvx_directory_v2', { enabled: false });
  });

  it('no paid placement: a payment record moves nobody, in any of the three lists', async () => {
    const lists = async () => [
      order(await read(base)),
      (
        (
          await request(server())
            .post('/api/v1/professionals/directory')
            .send({ category: 'carpenters', locality: ['testlook-area'] })
            .expect(200)
        ).body as { data: { slug: string }[] }
      ).data.map((x) => x.slug),
      (
        (
          await request(server())
            .get('/api/v1/professionals?category=carpenters&locality=testlook-area')
            .expect(200)
        ).body as { data: { slug: string }[] }
      ).data.map((x) => x.slug),
    ];
    await setting('features.mvx_directory_v2', { enabled: true });
    const before = await lists();
    // Credits are the only thing a member can be sold today; give them to whoever is last.
    for (const slugs of before) {
      expect(slugs.length).toBeGreaterThan(1);
      const last = Object.values(pros).find((p) => p.slug === slugs.at(-1))!;
      await h.db.sql`INSERT INTO credit_accounts (user_id, balance) VALUES (${last.userId}, 9000000)
                     ON CONFLICT (user_id) DO UPDATE SET balance = 9000000`;
      expect(await lists()).toEqual(before);
      await h.db.sql`DELETE FROM credit_accounts WHERE user_id = ${last.userId}`;
    }
    await setting('features.mvx_directory_v2', { enabled: false });
  });

  it('never shows a blocked pair, a suspended or a deleted professional', async () => {
    await h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id)
                   VALUES (${viewer.userId}, ${pros.plain.userId}),
                          (${pros.budget.userId}, ${viewer.userId})`;
    const mine = await read({ ...base, board_id: boardId }, viewer.token);
    expect(order(mine)).toEqual([pros.styled.slug]);
    expect(mine.total).toBe(1);
    // A block on the photo's professional also hides the photo as a source.
    await h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id)
                   VALUES (${other.userId}, ${pros.styled.userId})`;
    await look({ ...base, portfolio_image_id: imageId }, other.token).expect(404);
    await h.db.sql`UPDATE users SET status = 'suspended', suspended_at = now(),
                    suspension_reason_code = 'spam' WHERE id = ${pros.plain.userId}`;
    await h.db.sql`UPDATE professionals SET deleted_at = now() WHERE id = ${pros.budget.id}`;
    expect(order(await read(base))).toEqual([pros.styled.slug]);
  });

  it('sends the look with an enquiry, for the two participants only', async () => {
    await setting('features.messaging', { enabled: true });
    const enquiry = (body: object) =>
      request(server())
        .post('/api/v1/conversations')
        .set(bearer(viewer.token))
        .set('Idempotency-Key', randomUUID())
        .send(body);
    const send = {
      professional_id: pros.styled.id,
      first_message: { client_msg_id: randomUUID(), body: 'TEST I like this look' },
      look: { source: 'board', portfolio_image_id: imageId, style_ids: [styleId] },
    };
    await setting('features.mvx_look_search', { enabled: false });
    await enquiry(send).expect(404);
    await setting('features.mvx_look_search', { enabled: true });
    const made = await enquiry(send).expect(201);
    const id =
      (made.body as { conversation?: { id: string }; id?: string }).conversation?.id ??
      (made.body as { id: string }).id;
    const path = `/api/v1/conversations/${id}/look`;
    const mine = await request(server()).get(path).set(bearer(viewer.token)).expect(200);
    expect(EnquiryLook.parse(mine.body)).toMatchObject({ source: 'board', styles: [styleName] });
    expect(mine.body.credit).toContain('Look work');
    await request(server()).get(path).set(bearer(other.token)).expect(404);
    await setting('features.mvx_look_search', { enabled: false });
    await request(server()).get(path).set(bearer(viewer.token)).expect(404);
    await setting('features.mvx_look_search', { enabled: true });
  });

  it('sends the look with a consultation request, and replaces the earlier look', async () => {
    await setting('features.mvx_consultation', { enabled: true });
    const res = await request(server())
      .post('/api/v1/conversations/consultation')
      .set(bearer(viewer.token))
      .set('Idempotency-Key', randomUUID())
      .send({
        professional_id: pros.styled.id,
        room_type: 'kitchen',
        budget_band: '5_to_15l',
        timeline: 'exploring',
        mode: 'message_first',
        windows: [],
        client_msg_id: randomUUID(),
        look: { source: 'idea', portfolio_image_id: imageId },
      })
      // The same two people are already talking, so it joins that conversation.
      .expect(200);
    const id = (res.body as { conversation: { id: string } }).conversation.id;
    const read = await request(server())
      .get(`/api/v1/conversations/${id}/look`)
      .set(bearer(viewer.token))
      .expect(200);
    expect(EnquiryLook.parse(read.body)).toMatchObject({ source: 'idea', styles: [] });
    await setting('features.mvx_consultation', { enabled: false });
  });

  it('a trade that needs a registration lists nobody before the check', async () => {
    const [arch] = await h.db.sql<{ id: string; slug: string }[]>`
      SELECT id, slug FROM categories WHERE requires_registration IS NOT NULL LIMIT 1`;
    await h.db.sql`INSERT INTO professional_categories (professional_id, category_id)
                   VALUES (${pros.styled.id}, ${arch!.id}) ON CONFLICT DO NOTHING`;
    expect((await read({ ...base, trade: arch!.slug })).results).toEqual([]);
    await h.db.sql`UPDATE professionals SET coa_checked_at = now() WHERE id = ${pros.styled.id}`;
    expect(order(await read({ ...base, trade: arch!.slug }))).toEqual([pros.styled.slug]);
  });

  it('reads a board only for the people on it, and takes no address or project', async () => {
    await look({ ...base, board_id: boardId }).expect(404);
    await look({ ...base, board_id: boardId }, other.token).expect(404);
    await look({ ...base, pincode: '560034' }).expect(400);
    await look({ ...base, home_project_id: boardId }).expect(400);
    const photo = await read({ ...base, portfolio_image_id: imageId });
    expect(photo.applied.styles.map((s) => s.id)).toEqual([styleId]);
  });

  it("reads a concept's own style, through copies, only for its owner and their household", async () => {
    const person = viewer.userId;
    const file = async () => {
      const [f] = await h.db.sql<{ id: string }[]>`
        INSERT INTO files (owner_user_id, purpose, visibility, source_kind, storage_key, mime, size_bytes, variants,
                           scan_status, moderation_status, exif_stripped)
        VALUES (${person}, 'ai_output', 'private', 'ai_output', ${`incoming/int-03-${randomUUID()}`}, 'image/jpeg', 1000,
                '{"display":"v/d","thumb":"v/t"}', 'clean', 'approved', true) RETURNING id`;
      return f!.id;
    };
    const [home] = await h.db.sql<{ id: string }[]>`
      INSERT INTO home_projects (owner_user_id, name) VALUES (${person}, 'Look home') RETURNING id`;
    const [design] = await h.db.sql<{ id: string }[]>`
      INSERT INTO design_projects (owner_user_id, title, room_type, home_project_id)
      VALUES (${person}, 'Look study', 'study', ${home!.id}) RETURNING id`;
    const photo = await file();
    const [run] = await h.db.sql<{ id: string }[]>`
      INSERT INTO ai_runs (user_id, capability, status, prompt_version, input_hash, consent_version,
                           data_left_india)
      VALUES (${person}, 'room_redesign', 'done', 'p1', ${'b'.repeat(64)}, 'v1', true) RETURNING id`;
    await h.db.sql`
      INSERT INTO room_redesigns (run_id, user_id, project_id, base_version, source_file_id, request)
      VALUES (${run!.id}, ${person}, ${design!.id}, 0, ${photo}, ${JSON.stringify({ style_id: styleId })}::jsonb)`;
    const version = async (number: number, runId: string | null, from: string | null) => {
      const [v] = await h.db.sql<{ id: string }[]>`
        INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id,
                                       made_with_ai, run_id, source_version_id)
        VALUES (${design!.id}, ${person}, ${number}, ${from ? 'copy' : 'ai_redesign'}, ${await file()},
                ${photo}, true, ${runId}, ${from}) RETURNING id`;
      return v!.id;
    };
    const made = await version(1, run!.id, null);
    const copy = await version(2, null, made);
    const [again] = await h.db.sql<{ id: string }[]>`
      INSERT INTO ai_runs (user_id, capability, status, prompt_version, input_hash, consent_version,
                           data_left_india)
      VALUES (${person}, 'room_redesign', 'done', 'p1', ${'c'.repeat(64)}, 'v1', true) RETURNING id`;
    await h.db.sql`
      INSERT INTO room_redesigns (run_id, user_id, project_id, base_version, source_file_id, request)
      VALUES (${again!.id}, ${person}, ${design!.id}, 0, ${photo}, ${JSON.stringify({ variations_of: copy, count: 2 })}::jsonb)`;
    const another = await version(3, again!.id, null);
    for (const concept_id of [made, copy, another]) {
      const mine = await read({ ...base, concept_id }, viewer.token);
      expect(mine.applied.styles.map((s) => s.id)).toEqual([styleId]);
      expect(order(mine)[0]).toBe(pros.styled.slug);
      // The concept's picture is private: only its style is used.
      expect(mine.look_image).toBeNull();
    }
    // Made with no recorded style: the trade and city still answer; every style taken off does not.
    const plain = await version(4, null, null);
    const everyone = await read(base, viewer.token);
    expect(everyone.total).toBeGreaterThan(0);
    expect((await read({ ...base, concept_id: plain }, viewer.token)).total).toBe(everyone.total);
    expect(
      (await read({ ...base, concept_id: plain, style_ids: [] }, viewer.token)).results,
    ).toEqual([]);
    // A design with nothing approved names no concept; approved, its own id does.
    await look({ ...base, concept_id: design!.id }, viewer.token).expect(404);
    await h.db.sql`UPDATE design_projects SET approved_redesign_version_id = ${copy},
                          approved_by_user_id = ${person}, approved_at = now() WHERE id = ${design!.id}`;
    await look({ ...base, concept_id: design!.id }, viewer.token).expect(200);

    await look({ ...base, concept_id: made }).expect(404);
    await look({ ...base, concept_id: design!.id }, other.token).expect(404);
    const join = (role: string) => h.db.sql`
      INSERT INTO project_members (project_id, user_id, role, status, invited_by)
      VALUES (${home!.id}, ${other.userId}, ${role}, 'active', ${person})`;
    await join('professional');
    await look({ ...base, concept_id: design!.id }, other.token).expect(404);
    await h.db.sql`DELETE FROM project_members WHERE project_id = ${home!.id}`;
    await join('viewer');
    await look({ ...base, concept_id: design!.id }, other.token).expect(200);
    // On the project but neither approved nor saved to it: still the owner's alone.
    await look({ ...base, concept_id: made }, other.token).expect(404);
  });

  it('shows no unverified or suspended professional in 100 sampled results (AC-5)', async () => {
    const make = memberFactory(h, '92362');
    const states = ['not_started', 'pending', 'needs_more', 'rejected', 'suspended'] as const;
    const [area] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM localities WHERE city_slug = 'testlook-city' AND slug = 'testlook-area'`;
    const [cat] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM categories WHERE slug = 'carpenters'`;
    const good = new Set<string>();
    const bad = new Set<string>();
    for (let i = 0; i < 36; i++) {
      await h.valkey.flushdb();
      const m = await make('TEST Look Sample');
      await request(server())
        .post('/api/v1/professionals/me')
        .set(bearer(m.token))
        .send({ primary_category_id: cat!.id })
        .expect(201);
      const [row] = await h.db.sql<{ id: string; slug: string }[]>`
        SELECT id, slug FROM professionals WHERE user_id = ${m.userId}`;
      await h.db.sql`INSERT INTO professional_localities (professional_id, locality_id)
                     VALUES (${row!.id}, ${area!.id})`;
      // Two in three are listed; the rest take each other state in turn, and one account is suspended.
      if (i % 3 !== 0 || i === 33) {
        await h.db
          .sql`UPDATE professionals SET verification_status = 'verified', verified_at = now()
                        WHERE id = ${row!.id}`;
      } else {
        await h.db.sql`UPDATE professionals
                          SET verification_status = ${states[(i / 3) % 5]!}::verification_status
                        WHERE id = ${row!.id}`;
      }
      if (i === 33)
        await h.db.sql`UPDATE users SET status = 'suspended', suspended_at = now(),
                              suspension_reason_code = 'spam' WHERE id = ${m.userId}`;
      (i % 3 === 0 ? bad : good).add(row!.slug);
    }
    expect([good.size, bad.size]).toEqual([24, 12]);
    const sampled: string[] = [];
    for (const query of [
      base,
      { ...base, board_id: boardId },
      { ...base, budget_band: '5_to_15l' },
      { ...base, style_ids: [styleId] },
      { ...base, board_id: boardId, budget_band: '5_to_15l' },
    ]) {
      for (let offset: number | null = 0; offset !== null;) {
        const page: LookResults = await read({ ...query, offset }, viewer.token);
        sampled.push(...order(page));
        offset = page.next_offset;
      }
    }
    expect(sampled.length).toBeGreaterThanOrEqual(100);
    expect(sampled.filter((s) => bad.has(s))).toEqual([]);
    for (const s of good) expect(sampled).toContain(s);
  }, 60_000);

  it('puts city and trade matches first in 20 scripted looks, styled work among them (AC-2)', async () => {
    const make = memberFactory(h, '92363');
    const [area] = await h.db.sql<{ id: string }[]>`
      INSERT INTO localities (city_slug, slug, name) VALUES ('testlook-second', 'testlook-b', 'TEST Area B')
      ON CONFLICT (city_slug, slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`;
    const [otherStyle] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM styles WHERE id <> ${styleId} ORDER BY slug LIMIT 1`;
    const trades = await h.db.sql<{ id: string; slug: string }[]>`
      SELECT id, slug FROM categories WHERE slug IN ('carpenters', 'painters')`;
    const trade = (s: string) => trades.find((t) => t.slug === s)!.id;
    const inScope = new Set<string>();
    const styled = new Set<string>();
    // Fourteen carpenters in the city, eleven with work in the style, and three painters with work
    // in the same style who must never show for a carpenter look.
    for (let i = 0; i < 17; i++) {
      await h.valkey.flushdb();
      const m = await make('TEST Look City');
      const category = trade(i < 14 ? 'carpenters' : 'painters');
      await request(server())
        .post('/api/v1/professionals/me')
        .set(bearer(m.token))
        .send({ primary_category_id: category })
        .expect(201);
      const [row] = await h.db.sql<{ id: string; slug: string }[]>`
        SELECT id, slug FROM professionals WHERE user_id = ${m.userId}`;
      await h.db.sql`UPDATE professionals SET verification_status = 'verified', verified_at = now()
                      WHERE id = ${row!.id}`;
      await h.db.sql`INSERT INTO professional_localities (professional_id, locality_id)
                     VALUES (${row!.id}, ${area!.id})`;
      if (i < 14) inScope.add(row!.slug);
      if (i >= 11 && i < 14) continue;
      const [work] = await h.db.sql<{ id: string }[]>`
        INSERT INTO portfolio_projects (professional_id, title, category_id, status,
                                        rights_confirmed_at, published_at)
        VALUES (${row!.id}, 'City work', ${category}, 'published', now(), now()) RETURNING id`;
      await h.db.sql`INSERT INTO portfolio_project_styles (project_id, style_id)
                     VALUES (${work!.id}, ${styleId})`;
      if (i < 14) styled.add(row!.slug);
    }
    expect([inScope.size, styled.size]).toEqual([14, 11]);
    const city = { trade: 'carpenters', city: 'testlook-second' };
    const bands = [undefined, 'under_5l', '5_to_15l', '15_to_40l', '40l_plus'];
    const styles = [[styleId], [styleId, otherStyle!.id], [otherStyle!.id, styleId], [styleId]];
    let looks = 0;
    for (const budget_band of bands) {
      for (const [i, style_ids] of styles.entries()) {
        const res = await read(
          { ...city, style_ids, limit: 10, ...(budget_band ? { budget_band } : {}) },
          i % 2 ? viewer.token : undefined,
        );
        const top = order(res);
        expect(top).toHaveLength(10);
        expect(top.filter((slug) => inScope.has(slug))).toHaveLength(10);
        expect(top.filter((slug) => styled.has(slug)).length).toBeGreaterThanOrEqual(8);
        looks += 1;
      }
    }
    expect(looks).toBe(20);
  }, 60_000);
});
