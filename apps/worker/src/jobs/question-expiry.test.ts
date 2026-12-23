import { connectAs, createTempDatabase } from '@tatva/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runFollowNotices, runQuestionExpiry } from './question-expiry';

/**
 * PT-09: expiry at 72 hours by the clock (AC-3), the answer figures (FR-8) and the one-a-day notice
 * of a followed professional's new homes (AC-8), all run with the worker's own rights. TEST FIXTURES
 * only.
 */
let temp: Awaited<ReturnType<typeof createTempDatabase>>;
let worker: ReturnType<typeof connectAs>;
let categoryId: string;
let phone = 0;

const HOUR = 3_600_000;
const at = (base: Date, ms: number) => new Date(base.getTime() + ms);
/** The database driver takes instants as text here. */
const iso = (d: Date) => d.toISOString();

const flag = (name: string, enabled: boolean) => temp.sql`
  UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${`features.${name}`}`;

async function user(): Promise<string> {
  phone += 1;
  const [u] = await temp.sql<{ id: string }[]>`
    INSERT INTO users (phone, name, status, active_role)
    VALUES (${`+9198000399${String(phone).padStart(2, '0')}`}, 'Fixture', 'active', 'homeowner')
    RETURNING id`;
  return u!.id;
}

async function professional(): Promise<{ id: string; userId: string }> {
  const userId = await user();
  const [pro] = await temp.sql<{ id: string }[]>`
    INSERT INTO professionals (user_id, slug, display_name, primary_category_id, verification_status, verified_at)
    VALUES (${userId}, ${`pt09-pro-${phone}`}, ${`Studio ${phone}`}, ${categoryId}, 'verified', now())
    RETURNING id`;
  return { id: pro!.id, userId };
}

/** A published project with one ready photo; returns the photo's id. */
async function home(
  pro: { id: string; userId: string },
  title: string,
  published = new Date(),
): Promise<{ projectId: string; imageId: string }> {
  const [project] = await temp.sql<{ id: string }[]>`
    INSERT INTO portfolio_projects (professional_id, title, category_id, status, rights_confirmed_at, published_at)
    VALUES (${pro.id}, ${title}, ${categoryId}, 'published', now(), ${iso(published)}) RETURNING id`;
  const [file] = await temp.sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status,
                       moderation_status, exif_stripped)
    VALUES (${pro.userId}, 'portfolio', ${`pt09/${project!.id}`}, 'image/jpeg', 10, 'clean', 'approved', true)
    RETURNING id`;
  const [image] = await temp.sql<{ id: string }[]>`
    INSERT INTO portfolio_images (project_id, file_id) VALUES (${project!.id}, ${file!.id}) RETURNING id`;
  return { projectId: project!.id, imageId: image!.id };
}

async function question(
  imageId: string,
  proId: string,
  asker: string,
  askedAt: Date,
  status: 'waiting' | 'answered' | 'declined' | 'expired' = 'waiting',
): Promise<string> {
  const done = status === 'waiting' ? null : iso(askedAt);
  const [q] = await temp.sql<{ id: string }[]>`
    INSERT INTO photo_questions (portfolio_image_id, asker_user_id, professional_id, body, status,
                                 decline_reason, answer_body, answered_at, closed_at, asked_at, expires_at)
    VALUES (${imageId}, ${asker}, ${proId}, 'Which stone is this?', ${status},
            ${status === 'declined' ? 'no_time' : null}, ${status === 'answered' ? 'Kota' : null},
            ${status === 'answered' ? done : null}, ${done}, ${iso(askedAt)}, ${iso(at(askedAt, 72 * HOUR))})
    RETURNING id`;
  return q!.id;
}

const statusOf = async (id: string) =>
  (await temp.sql<{ status: string }[]>`SELECT status FROM photo_questions WHERE id = ${id}`)[0]!
    .status;
const notices = (userId: string, code: string) =>
  temp.sql<{ title: string; body: string | null }[]>`
    SELECT title, body FROM notifications WHERE user_id = ${userId} AND event_code = ${code}
     ORDER BY created_at`;
const stats = async (proId: string) =>
  (
    await temp.sql<{ sample: number; answered: number }[]>`
      SELECT sample, answered FROM professional_question_stats WHERE professional_id = ${proId}`
  )[0];

beforeAll(async () => {
  temp = await createTempDatabase();
  worker = connectAs(temp.url, 'tatva_worker');
  const [category] = await temp.sql<{ id: string }[]>`
    SELECT id FROM categories WHERE status = 'active' ORDER BY slug LIMIT 1`;
  categoryId = category!.id;
});
beforeEach(async () => {
  await flag('mvx_photo_questions', true);
  await flag('mvx_community_follows', true);
});
afterAll(async () => {
  await worker?.end();
  await temp?.drop();
});

describe('PT-09 question expiry', () => {
  it('does nothing while the switch is off', async () => {
    await flag('mvx_photo_questions', false);
    const pro = await professional();
    const { imageId } = await home(pro, 'Off home');
    const id = await question(imageId, pro.id, await user(), new Date(Date.now() - 80 * HOUR));
    expect(await runQuestionExpiry(worker)).toEqual({ expired: 0, told: 0, professionals: 0 });
    expect(await statusOf(id)).toBe('waiting');
    await temp.sql`DELETE FROM photo_questions WHERE id = ${id}`;
  });

  it('expires five of five at 72 hours, none a minute before, and tells each asker once (AC-3)', async () => {
    const pro = await professional();
    const { imageId } = await home(pro, 'Clock home');
    const asked = new Date(Date.now() - HOUR);
    const askers: string[] = [];
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      askers.push(await user());
      ids.push(await question(imageId, pro.id, askers[i]!, asked));
    }
    expect((await runQuestionExpiry(worker, at(asked, 72 * HOUR - 60_000))).expired).toBe(0);
    expect(await Promise.all(ids.map(statusOf))).toEqual(Array(5).fill('waiting'));

    const run = await runQuestionExpiry(worker, at(asked, 72 * HOUR + 5 * 60_000));
    expect(run).toMatchObject({ expired: 5, told: 5 });
    expect(await Promise.all(ids.map(statusOf))).toEqual(Array(5).fill('expired'));
    expect(await stats(pro.id)).toEqual({ sample: 5, answered: 0 });

    expect((await runQuestionExpiry(worker, at(asked, 73 * HOUR))).expired).toBe(0);
    for (const asker of askers) {
      const told = await notices(asker, 'NTF-29');
      expect(told).toEqual([
        {
          title: 'Time ran out on your question about "Clock home"',
          body: 'You can request a consultation instead.',
        },
      ]);
    }
  });

  it('expires an open question at once when the professional is suspended or hidden', async () => {
    const suspended = await professional();
    const gone = await question(
      (await home(suspended, 'Suspended home')).imageId,
      suspended.id,
      await user(),
      new Date(),
    );
    const steady = await professional();
    const open = await question(
      (await home(steady, 'Steady home')).imageId,
      steady.id,
      await user(),
      new Date(),
    );
    await temp.sql`UPDATE users SET status = 'suspended', suspended_at = now(), suspension_reason_code = 'abuse' WHERE id = ${suspended.userId}`;
    expect((await runQuestionExpiry(worker)).expired).toBe(1);
    expect(await statusOf(gone)).toBe('expired');
    expect(await statusOf(open)).toBe('waiting');
  });

  it('expires across a block without telling anyone', async () => {
    const pro = await professional();
    const asker = await user();
    const id = await question(
      (await home(pro, 'Blocked home')).imageId,
      pro.id,
      asker,
      new Date(Date.now() - 73 * HOUR),
    );
    await temp.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${pro.userId}, ${asker})`;
    expect(await runQuestionExpiry(worker)).toMatchObject({ expired: 1, told: 0 });
    expect(await statusOf(id)).toBe('expired');
    expect(await notices(asker, 'NTF-29')).toHaveLength(0);
  });

  it('counts settled questions of the last 90 days only, and drops figures that aged out', async () => {
    const pro = await professional();
    const { imageId } = await home(pro, 'Rate home');
    const asker = await user();
    const now = new Date();
    for (const status of ['answered', 'answered', 'declined', 'expired', 'waiting'] as const) {
      await question(imageId, pro.id, asker, at(now, -2 * HOUR), status);
    }
    await question(imageId, pro.id, asker, at(now, -91 * 24 * HOUR), 'answered');
    await runQuestionExpiry(worker, now);
    expect(await stats(pro.id)).toEqual({ sample: 4, answered: 2 });
    await runQuestionExpiry(worker, at(now, 200 * 24 * HOUR));
    expect(await stats(pro.id)).toBeUndefined();
  });
});

describe('PT-09 followed-professional notice', () => {
  // Noon in India on a fixed day, so "one a day" never straddles midnight.
  const noon = new Date('2026-12-20T06:30:00Z');
  const follow = (userId: string, proId: string) => temp.sql`
    INSERT INTO follows (follower_user_id, target_kind, target_id, created_at)
    VALUES (${userId}, 'professional', ${proId}, ${iso(at(noon, -240 * HOUR))})`;
  /** The notice row carries the real clock; the test moves it to the run's. */
  const stamp = (userId: string, when: Date) => temp.sql`
    UPDATE notifications SET created_at = ${iso(when)}
     WHERE user_id = ${userId} AND event_code = 'NTF-44' AND created_at > ${iso(at(noon, 48 * HOUR))}`;

  it('sends one notice for three homes in a day, and the next day only for a newer one (AC-8)', async () => {
    const pro = await professional();
    const member = await user();
    await follow(member, pro.id);
    await home(pro, 'First home', at(noon, -3 * HOUR));
    await home(pro, 'Second home', at(noon, -2 * HOUR));

    await runFollowNotices(worker, noon);
    await stamp(member, noon);
    expect(await notices(member, 'NTF-44')).toEqual([
      {
        title: expect.stringMatching(/^New home from Studio/) as string,
        body: '"Second home" and 1 more from the professionals you follow.',
      },
    ]);

    await home(pro, 'Third home', at(noon, HOUR));
    await runFollowNotices(worker, at(noon, 2 * HOUR));
    await runFollowNotices(worker, at(noon, 4 * HOUR));
    expect(await notices(member, 'NTF-44')).toHaveLength(1);

    await runFollowNotices(worker, at(noon, 24 * HOUR));
    await stamp(member, at(noon, 24 * HOUR));
    const all = await notices(member, 'NTF-44');
    expect(all).toHaveLength(2);
    expect(all[1]!.body).toBe('"Third home" is now in Following.');
    await runFollowNotices(worker, at(noon, 47 * HOUR));
    expect(await notices(member, 'NTF-44')).toHaveLength(2);
  });

  it('says nothing for a blocked pair, a hidden professional, an older home, or while off', async () => {
    const blockedPro = await professional();
    const hiddenPro = await professional();
    const olderPro = await professional();
    const member = await user();
    for (const p of [blockedPro, hiddenPro, olderPro]) await follow(member, p.id);
    await home(blockedPro, 'Blocked', at(noon, -HOUR));
    await home(hiddenPro, 'Hidden', at(noon, -HOUR));
    await home(olderPro, 'Before the follow', at(noon, -300 * HOUR));
    await temp.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${blockedPro.userId}, ${member})`;
    await temp.sql`UPDATE users SET status = 'suspended', suspended_at = now(), suspension_reason_code = 'abuse' WHERE id = ${hiddenPro.userId}`;
    await runFollowNotices(worker, noon);
    expect(await notices(member, 'NTF-44')).toHaveLength(0);

    await temp.sql`DELETE FROM blocks WHERE blocked_user_id = ${member}`;
    await flag('mvx_community_follows', false);
    expect(await runFollowNotices(worker, noon)).toEqual({ sent: 0 });
    await flag('mvx_community_follows', true);
    await runFollowNotices(worker, noon);
    expect(await notices(member, 'NTF-44')).toHaveLength(1);
  });
});
