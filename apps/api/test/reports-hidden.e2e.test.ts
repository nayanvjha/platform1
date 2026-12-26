import { randomUUID } from 'node:crypto';
import {
  AdminReportList,
  BoardComment,
  BoardComments,
  BoardDetail,
  HomesPage,
  IdeaList,
  MyPhotoQuestion,
  MyPhotoQuestionPage,
  PortfolioProjectPublic,
  ProfessionalProfile,
  ProfessionalReviewPage,
  ProPhotoQuestionPage,
  PublicPhotoAnswers,
  RecentIdeas,
  RelatedIdeas,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';
import { setWebSignin, WEB_ORIGIN, webGet, webSignIn, webWrite } from './web-member';

/**
 * PT-10 FR-3 and AC-1: what a member reports leaves that member's own list reads at once, stays for
 * everyone else and reaches the staff queue within 5 seconds, in 10 of 10 reports. The library
 * design and plan comment cases live with their own fixtures.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let pro: Member & { proId: string };
let pro2: Member & { proId: string };
let slug: string;
let reporter: Member;
let other: Member;
let staff: string;
let project: { id: string; images: string[] };
let seed: string;

const API = '/api/v1';
const get = (path: string, who?: Member) => {
  const r = request(k.server()).get(`${API}${path}`);
  return who ? r.set(bearer(who.token)) : r;
};
const post = (path: string, who: Member, body: object) =>
  request(k.server())
    .post(`${API}${path}`)
    .set(bearer(who.token))
    .set('Idempotency-Key', randomUUID())
    .send(body);
const read = async <T>(
  schema: { parse: (v: unknown) => T },
  path: string,
  who?: Member,
): Promise<T> => schema.parse((await get(path, who).expect(200)).body);

async function queued(type: string, id: string): Promise<boolean> {
  const res = await request(k.server())
    .get(`${API}/admin/reports?target_type=${type}&limit=50`)
    .set('Cookie', staff)
    .set('Origin', ADMIN_ORIGIN)
    .expect(200);
  return AdminReportList.parse(res.body).data.some(
    (r) => r.kind === 'report' && r.target_id === id,
  );
}

/** One report: seen before, gone for the reporter, kept for everyone else, queued, within 5 s. */
async function reported(
  who: Member,
  type: string,
  id: string,
  mine: () => Promise<boolean>,
  others: (() => Promise<boolean>)[],
) {
  expect(await mine()).toBe(true);
  const from = Date.now();
  await post('/reports', who, { target_type: type, target_id: id, reason: 'spam' }).expect(201);
  expect(await mine()).toBe(false);
  for (const sees of others) expect(await sees()).toBe(true);
  expect(await queued(type, id)).toBe(true);
  expect(Date.now() - from).toBeLessThan(5000);
}

async function work(token: string, photos: number, title: string) {
  await h.valkey.flushdb();
  const p = await k.kit.published(token, photos, title);
  return { id: p.id, images: p.images.map((i) => i.id) };
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  k = conversationKit(h, '9712');
  const flags = [
    'canvas',
    'mvx_reviews',
    'mvx_community_follows',
    'mvx_photo_questions',
    'mvx_directory_v2',
    'studio',
  ];
  for (const key of [...flags, 'mvx_photo_answers_public']) {
    await h.db.sql`INSERT INTO settings (key, value, description)
                   VALUES (${`features.${key}`}, '{"enabled":true}'::jsonb, 'test')
                   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
  }
  await h.db.sql`INSERT INTO settings (key, value)
                 VALUES ('features.flags', ${JSON.stringify({
                   overrides: { collections: true, mvx_board_collab: true },
                 })}::jsonb)
                 ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
  await h.db.sql`UPDATE settings SET value = value || '{"thin_supply_min_per_room":0}'
                  WHERE key = 'ideas.feed'`;
  pro = await k.verifiedPro('Meera Shah');
  pro2 = await k.verifiedPro('Nikhil Rao');
  slug = (
    await h.db.sql<{ slug: string }[]>`
    SELECT slug FROM professionals WHERE id = ${pro.proId}`
  )[0]!.slug;
  project = await work(pro.token, 3, 'Quiet flat');
  seed = (await work(pro2.token, 1, 'Seed room')).images[0]!;
  reporter = await k.homeowner('Asha Rao', 'homeowner');
  other = await k.homeowner('Ravi Kumar', 'homeowner');
  staff = await staffSession(h, 'ops-hidden@tatva.test', 'ops');
  await h.valkey.flushdb();
});
afterAll(async () => {
  await h?.close();
});

const inFeed = (id: string, who?: Member) => async () =>
  (await read(IdeaList, '/ideas?limit=40', who)).data.some((i) => i.id === id);
const inPhotos = (projectId: string, id: string, who?: Member) => async () =>
  (await read(PortfolioProjectPublic, `/portfolio-projects/${projectId}`, who)).images.some(
    (i) => i.id === id,
  );
const inProfile = (id: string, who?: Member) => async () =>
  (await read(ProfessionalProfile, `/professionals/${slug}`, who)).projects.some(
    (p) => p.id === id,
  );
const inHomes = (id: string, who?: Member) => async () =>
  (await read(HomesPage, '/community/homes', who)).data.some((s) => s.project_id === id);

describe('a reported item leaves the reporter and nobody else (PT-10 AC-1)', () => {
  it('1. a photo leaves the ideas feed', async () => {
    const id = project.images[0]!;
    await reported(reporter, 'portfolio_image', id, inFeed(id, reporter), [
      inFeed(id, other),
      inFeed(id),
    ]);
  });

  it('2. a photo leaves related ideas', async () => {
    // The newest project of its professional, so the rail's caps offer it to everyone.
    const id = (await work(pro.token, 1, 'Newest room')).images[0]!;
    const related = (who?: Member) => async () =>
      (await read(RelatedIdeas, `/ideas/${seed}/related`, who)).data.some((i) => i.id === id);
    await reported(reporter, 'portfolio_image', id, related(reporter), [related(other), related()]);
  });

  it('3. a photo leaves its project, which keeps the rest', async () => {
    const id = project.images[2]!;
    await reported(reporter, 'portfolio_image', id, inPhotos(project.id, id, reporter), [
      inPhotos(project.id, id, other),
      inPhotos(project.id, id),
    ]);
  });

  it('4. a photo leaves recently viewed ideas', async () => {
    const id = seed;
    await get(`/ideas/${id}`, reporter).expect(200);
    await get(`/ideas/${id}`, other).expect(200);
    const viewed = (who: Member) => async () =>
      (await read(RecentIdeas, '/ideas/recently-viewed', who)).data.some((i) => i.id === id);
    await reported(reporter, 'portfolio_image', id, viewed(reporter), [viewed(other)]);
    // The detail stays readable: only lists leave it out.
    await get(`/ideas/${id}`, reporter).expect(200);
  });

  it('5. a project leaves the profile and the feed', async () => {
    const second = await work(pro.token, 1, 'Corner kitchen');
    await reported(reporter, 'portfolio_project', second.id, inProfile(second.id, reporter), [
      inProfile(second.id, other),
      inProfile(second.id),
    ]);
    expect(await inFeed(second.images[0]!, reporter)()).toBe(false);
    expect(await inFeed(second.images[0]!)()).toBe(true);
  });

  it('6. a home leaves the community homes', async () => {
    // Its own project: an earlier case may have reported a photo of another.
    const third = await work(pro.token, 1, 'Study wall');
    await reported(reporter, 'portfolio_project', third.id, inHomes(third.id, reporter), [
      inHomes(third.id, other),
      inHomes(third.id),
    ]);
  });

  it('7. a review leaves the profile reviews', async () => {
    const author = await k.homeowner('Ritu Menon', 'homeowner');
    const conversation = await k.enquire(author.token, pro.proId);
    const [job] = await h.db.sql<{ id: string }[]>`
      INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                            accepted_estimate_version, accepted_at, closed_at, created_by_user_id)
      VALUES (${conversation.conversation.id}, ${author.userId}, ${pro.proId}, 'Kitchen', 'closed',
              1, now(), now(), ${pro.userId})
      RETURNING id`;
    const res = await post(`/projects/${job!.id}/review`, author, {
      rating: 4,
      body: 'Neat work, on time, and the site was left clean.',
    }).expect(201);
    const id = (res.body as { id: string }).id;
    const listed = (who?: Member) => async () =>
      (await read(ProfessionalReviewPage, `/professionals/${slug}/reviews`, who)).data.some(
        (r) => r.id === id,
      );
    await reported(reporter, 'review', id, listed(reporter), [listed(other), listed()]);
  });

  const ask = async (who: Member) =>
    MyPhotoQuestion.parse(
      (
        await post(`/photos/${project.images[0]}/questions`, who, {
          question: 'Which stone is on the floor here?',
        }).expect(201)
      ).body,
    ).id;
  const answer = (id: string) =>
    post(`/questions/${id}/answer`, pro, { answer: 'Kota stone.', publish: true }).expect(200);
  const published = (id: string, who?: Member) => async () =>
    (
      await read(PublicPhotoAnswers, `/portfolio-images/${project.images[0]}/questions`, who)
    ).data.some((q) => q.id === id);
  const received = (id: string) => async () =>
    (await read(ProPhotoQuestionPage, '/professionals/me/questions', pro)).data.some(
      (q) => q.id === id,
    );
  const mine = (id: string, who: Member) => async () =>
    (await read(MyPhotoQuestionPage, '/me/questions', who)).data.find((q) => q.id === id);

  it('8. a question leaves the professional queue and their view of the story answers', async () => {
    const id = await ask(other);
    await answer(id);
    await reported(pro, 'photo_question', id, received(id), [
      async () => Boolean(await mine(id, other)()),
      published(id, reporter),
      published(id),
    ]);
    expect(await published(id, pro)()).toBe(false);
  });

  it('9. an answer leaves the asker, whose own question stays', async () => {
    const id = await ask(reporter);
    await answer(id);
    await reported(
      reporter,
      'photo_answer',
      id,
      async () => Boolean((await mine(id, reporter)())?.answer),
      [published(id, other), published(id), received(id)],
    );
    expect(await published(id, reporter)()).toBe(false);
    expect(await mine(id, reporter)()).toMatchObject({
      status: 'answered',
      answer: null,
      answer_held: true,
    });
  });

  it('10. a board comment leaves the list', async () => {
    const owner = await k.homeowner('Dev Khanna', 'homeowner');
    const made = await post('/boards', owner, { name: 'Kitchen ideas' }).expect(201);
    const board = BoardDetail.parse(made.body).id;
    for (const m of [reporter, other]) {
      await h.db
        .sql`INSERT INTO board_members (board_id, user_id, role, status, invited_by, accepted_at)
                     VALUES (${board}, ${m.userId}, 'commenter', 'active', ${owner.userId}, now())`;
    }
    const comment = BoardComment.parse(
      (await post(`/boards/${board}/comments`, owner, { body: 'Buy from me' }).expect(201)).body,
    ).id;
    const sees = (who: Member) => async () =>
      (await read(BoardComments, `/boards/${board}/comments`, who)).data.some(
        (c) => c.id === comment,
      );
    await reported(reporter, 'board_comment', comment, sees(reporter), [sees(other), sees(owner)]);
  });

  it('a reported message is not previewed to the reporter in the inbox', async () => {
    const conversation = await k.enquire(other.token, pro.proId);
    const id = conversation.conversation.id;
    const message = await k.insertMessage(id, pro.userId, 'Pay me in cash today.');
    const preview = async (who: Member) =>
      (await get('/conversations', who).expect(200)).body as object;
    expect(JSON.stringify(await preview(other))).toContain('Pay me in cash today.');
    await post('/reports', other, {
      target_type: 'message',
      target_id: message,
      reason: 'spam',
    }).expect(201);
    expect(JSON.stringify(await preview(other))).not.toContain('Pay me in cash today.');
    expect(JSON.stringify(await preview(pro))).toContain('Pay me in cash today.');
  });

  it('the website reads the same lists as the signed-in member, by the cookie', async () => {
    await setWebSignin(h, true);
    const web = await webSignIn(h, '9712900001');
    const home = await work(pro.token, 2, 'Garden room');
    const image = home.images[1]!;
    const newest = (await work(pro.token, 1, 'Front hall')).images[0]!;
    const [review] = await h.db.sql<{ id: string }[]>`
      SELECT r.id FROM professional_reviews r WHERE r.professional_id = ${pro.proId} LIMIT 1`;
    const otherHome = (await work(pro.token, 1, 'Side porch')).id;
    // Path, what must leave it, and the words that show it is there.
    const pages: [string, string, string][] = [
      ['/ideas?limit=40', 'portfolio_image', newest],
      [`/ideas/${seed}/related`, 'portfolio_image', newest],
      [`/portfolio-projects/${home.id}`, 'portfolio_image', image],
      [`/professionals/${slug}`, 'portfolio_project', otherHome],
      ['/community/homes', 'portfolio_project', otherHome],
      [`/professionals/${slug}/reviews`, 'review', review!.id],
    ];
    const has = async (path: string, id: string, asMember: boolean) => {
      await h.valkey.flushdb();
      const res = asMember ? await webGet(h, web, `${API}${path}`) : await get(path);
      expect(res.status, path).toBe(200);
      return JSON.stringify(res.body).includes(id);
    };
    for (const [path, , id] of pages) expect(await has(path, id, true), path).toBe(true);
    for (const [id, type] of new Map(pages.map(([, t, item]) => [item, t])))
      await h.db.sql`INSERT INTO reports (reporter_user_id, target_type, target_id, reason)
                     VALUES (${web.userId}, ${type}, ${id}, 'spam')`;
    for (const [path, , id] of pages) {
      expect(await has(path, id, true), path).toBe(false);
      expect(await has(path, id, false), `${path} for a guest`).toBe(true);
    }
  });

  it('the website searches as the signed-in member, and only with the CSRF pair', async () => {
    await setWebSignin(h, true);
    const web = await webSignIn(h, '9712900002');
    const photo = (await work(pro.token, 1, 'Blue pantry')).images[0]!;
    // Search covers the designs staff have picked.
    await h.db.sql`
      INSERT INTO studio_designs (source_kind, portfolio_image_id, category_id, title, summary, status,
                                  published_at)
      VALUES ('idea', ${photo}, (SELECT id FROM studio_categories WHERE slug = 'living-rooms'),
              'Blue pantry', 'Open shelves.', 'published', now())`;
    await h.db.sql`UPDATE studio_designs SET search_text = studio_search_text(id)
                    WHERE portfolio_image_id = ${photo}`;
    const cover = (await work(pro.token, 1, 'Cane veranda')).id;
    const searches: [string, object, string][] = [
      ['/studio/search', { q: 'pantry', limit: 6 }, photo],
      ['/professionals/search', { q: 'Meera Shah', limit: 6 }, 'Cane veranda'],
      ['/professionals/directory', { limit: 24 }, 'Cane veranda'],
    ];
    const sees = async (path: string, body: object, what: string, asMember: boolean) => {
      await h.valkey.flushdb();
      const req = asMember
        ? webWrite(h, web, 'post', `${API}${path}`)
        : request(k.server()).post(`${API}${path}`);
      const res = await req.send(body);
      expect(res.status, path).toBe(200);
      return JSON.stringify(res.body).includes(what);
    };
    const list = async () =>
      JSON.stringify((await webGet(h, web, `${API}/professionals?limit=24`)).body);
    for (const [path, body, what] of searches)
      expect(await sees(path, body, what, true), path).toBe(true);
    expect(await list()).toContain('Cane veranda');
    for (const [type, id] of [
      ['portfolio_image', photo],
      ['portfolio_project', cover],
    ] as const)
      await h.db.sql`INSERT INTO reports (reporter_user_id, target_type, target_id, reason)
                     VALUES (${web.userId}, ${type}, ${id}, 'spam')`;
    for (const [path, body, what] of searches) {
      expect(await sees(path, body, what, true), path).toBe(false);
      expect(await sees(path, body, what, false), `${path} for a guest`).toBe(true);
      // The cookie alone, as another site could make a browser send it, is refused.
      await request(k.server())
        .post(`${API}${path}`)
        .set('Cookie', web.cookie)
        .set('Origin', WEB_ORIGIN)
        .send(body)
        .expect(403);
    }
    expect(await list()).not.toContain('Cane veranda');
  });

  it('a professional card never uses a reported project as its cover', async () => {
    const latest = await work(pro.token, 1, 'Latest stairs');
    const cover = async (who?: Member) =>
      JSON.stringify((await get('/professionals?limit=20', who).expect(200)).body).includes(
        'Latest stairs',
      );
    await reported(reporter, 'portfolio_project', latest.id, () => cover(reporter), [
      () => cover(other),
      () => cover(),
    ]);
  });

  it('a report that is no longer open or in review stops applying', async () => {
    const id = project.images[0]!;
    await h.db.sql`DELETE FROM reports WHERE target_id = ${id}`;
    expect(await inFeed(id, reporter)()).toBe(true);
  });
});
