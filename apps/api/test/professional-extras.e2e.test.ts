import { setTimeout as wait } from 'node:timers/promises';
import {
  AdminProfessionalRecord,
  AdminQualification,
  CanonicalSlug,
  DiscoveryRevision,
  ProfessionalExtras,
  ProfessionalExtrasSelf,
  ProfessionalProfile,
  ProfessionalRateBasis,
  ProfessionalSelf,
} from '@tatva/contracts';
import { PROFESSIONAL_DECLARATION, PROFESSIONAL_RATE_BASES } from '@tatva/core';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { REVISION_MEMO_MS } from '../src/modules/discovery/revision.service';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { errorOf, statusWithBody } from './portfolio';
import { ADMIN_ORIGIN, staffSession } from './staff-session';
import { verificationKit } from './verification';

/**
 * Logo, qualifications, typical prices and the declaration (TATVA-DOCS/51, 08), through the real
 * routes. Each safeguard has its own test, so that removing one makes one named test fail.
 */
let h: Harness;
let kit: ReturnType<typeof verificationKit>;
const cookies = {} as Record<'ops' | 'support', string>;
const server = () => h.app.getHttpServer();
const ME = '/api/v1/professionals/me';
const MADE_UP = '7d0b8b1e-1c1a-4d2a-9a55-6f0f1f1f1f1f';
const REASON = 'Checked against the public register';
const DEGREE = {
  kind: 'degree',
  title: 'Bachelor of Architecture',
  institution: 'SPA',
  year: 2014,
};
const DIPLOMA = { kind: 'diploma', title: 'Diploma in Interior Design' };
const PRICE = { basis: 'per_sqft', amount_min_paise: 12_000, amount_max_paise: 25_000 };

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 14 });
  kit = verificationKit(h, '97791');
  await h.db.sql`UPDATE settings SET value = jsonb_set(value, '{per_ip_hour}', '1000')
    WHERE key = 'auth.otp'`;
  for (const role of ['ops', 'support'] as const)
    cookies[role] = await staffSession(h, `${role}@tatva.test`, role);
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  const keys = await h.valkey.keys('rl:*');
  if (keys.length) await h.valkey.del(...keys);
});

type Pro = { token: string; proId: string; userId: string; slug: string };

/** A carpenter whose profile is public. The approval itself is tested in admin-professionals. */
async function pro(name: string, opts: { live?: boolean; primary?: string } = {}): Promise<Pro> {
  const p = await kit.professional(name, { photos: 0, primary: opts.primary });
  if (opts.live !== false)
    await h.db.sql`UPDATE professionals SET verification_status = 'verified', verified_at = now()
      WHERE id = ${p.proId}`;
  const [row] = await h.db.sql<{ slug: string; user_id: string }[]>`
    SELECT slug, user_id FROM professionals WHERE id = ${p.proId}`;
  return { token: p.token, proId: p.proId, slug: row!.slug, userId: row!.user_id };
}
const put = (token: string, part: 'logo' | 'qualifications' | 'rates', body: object) =>
  request(server()).put(`${ME}/${part}`).set(bearer(token)).send(body);
const saved = async (token: string, part: 'logo' | 'qualifications' | 'rates', body: object) =>
  ProfessionalExtrasSelf.parse((await put(token, part, body).expect(statusWithBody(200))).body);
const mine = async (token: string) =>
  ProfessionalExtrasSelf.parse(
    (await request(server()).get(`${ME}/extras`).set(bearer(token)).expect(200)).body,
  );
const publicRaw = (slug: string) => request(server()).get(`/api/v1/professionals/${slug}/extras`);
const shown = async (slug: string) =>
  ProfessionalExtras.parse((await publicRaw(slug).expect(statusWithBody(200))).body);
const image = (fileId: string) => request(server()).get(`/api/v1/public/images/${fileId}/display`);

async function coverFile(token: string, moderation: 'approved' | 'pending' = 'approved') {
  const id = await kit.files.uploaded(token, 'cover');
  await kit.files.processed(id, moderation);
  return id;
}
const check = (
  who: 'ops' | 'support',
  proId: string,
  qualificationId: string,
  body: object,
  reason: string | null = REASON,
) => {
  const r = request(server())
    .post(`/api/v1/admin/professionals/${proId}/qualifications/${qualificationId}/check`)
    .set('Cookie', cookies[who])
    .set('Origin', ADMIN_ORIGIN);
  return (reason === null ? r : r.set('X-Action-Reason', encodeURIComponent(reason))).send(body);
};
const recordOf = async (proId: string) =>
  AdminProfessionalRecord.parse(
    (
      await request(server())
        .get(`/api/v1/admin/professionals/${proId}`)
        .set('Cookie', cookies.ops)
        .set('X-Access-Reason', encodeURIComponent(REASON))
        .expect(statusWithBody(200))
    ).body,
  );
async function revision(): Promise<string> {
  await wait(REVISION_MEMO_MS + 50);
  const res = await request(server()).get('/api/v1/discovery/revision').expect(200);
  return DiscoveryRevision.parse(res.body).revision;
}
const fieldsOf = (body: unknown) =>
  (errorOf(body).details as { fields: { path?: string; field?: string; rule: string }[] }).fields;

describe('the owner routes', () => {
  it('start empty, save each part and read back; `me` is never taken for a slug', async () => {
    const p = await pro('Extras Owner');
    expect(await mine(p.token)).toEqual({
      logo: null,
      qualifications: [],
      rates: [],
      rate_bases: ['per_sqft', 'per_piece', 'per_day'],
    });
    const logo = await coverFile(p.token);
    await saved(p.token, 'logo', { file_id: logo });
    await saved(p.token, 'qualifications', { items: [DEGREE, DIPLOMA] });
    const after = await saved(p.token, 'rates', {
      items: [PRICE, { basis: 'per_day', amount_min_paise: 150_000, note: 'Labour only' }],
    });
    expect(await mine(p.token)).toMatchObject({
      logo: { file_id: logo },
      qualifications: [
        { ...DEGREE, checked: false },
        { ...DIPLOMA, institution: null, year: null, checked: false },
      ],
      rates: [
        { ...PRICE, note: null },
        {
          basis: 'per_day',
          amount_min_paise: 150_000,
          amount_max_paise: null,
          note: 'Labour only',
        },
      ],
    });
    expect((await fetch(after.logo!.url!)).status).toBe(200);
  });

  it('never grow the existing profile answers', async () => {
    const p = await pro('Strict Phone');
    await saved(p.token, 'qualifications', { items: [DIPLOMA] });
    const self = await request(server()).get(ME).set(bearer(p.token)).expect(200);
    ProfessionalSelf.strict().parse(self.body);
    const profile = await request(server()).get(`/api/v1/professionals/${p.slug}`).expect(200);
    ProfessionalProfile.strict().parse(profile.body);
    for (const body of [self.body, profile.body])
      expect(JSON.stringify(body)).not.toContain(DIPLOMA.title);
  });

  it('need a professional session with a profile', async () => {
    const p = await pro('Session Needed');
    for (const part of ['logo', 'qualifications', 'rates'] as const)
      await request(server()).put(`${ME}/${part}`).send({ items: [] }).expect(401);
    await request(server()).get(`${ME}/extras`).expect(401);
    await h.db
      .sql`UPDATE users SET status = 'suspended', suspended_at = now(), suspension_reason_code = 'other' WHERE id = ${p.userId}`;
    expect(errorOf((await put(p.token, 'rates', { items: [] })).body).code).toBe(
      'ACCOUNT_SUSPENDED',
    );
    await mine(p.token);
    const fresh = await kit.member('Not Started');
    const res = await request(server()).get(`${ME}/extras`).set(bearer(fresh.token)).expect(404);
    expect(errorOf(res.body).details).toMatchObject({ reason: 'not_started' });
  });

  it("cannot touch another professional's qualification", async () => {
    const a = await pro('First Owner');
    const b = await pro('Second Owner');
    const [own] = (await saved(a.token, 'qualifications', { items: [DEGREE] })).qualifications;
    const res = await put(b.token, 'qualifications', { items: [{ ...DIPLOMA, id: own!.id }] });
    expect(res.status).toBe(400);
    expect(fieldsOf(res.body)).toEqual([{ path: 'items.0.id', rule: 'unknown_qualification' }]);
    await saved(b.token, 'qualifications', { items: [] });
    expect((await mine(a.token)).qualifications).toEqual([own]);
  });

  it('keep the limits: 10 qualifications, 8 prices, highest not below lowest', async () => {
    const p = await pro('Limit Tester');
    const many = (n: number, item: object) => ({ items: Array.from({ length: n }, () => item) });
    await put(p.token, 'qualifications', many(10, DIPLOMA)).expect(200);
    await put(p.token, 'qualifications', many(11, DIPLOMA)).expect(400);
    await put(p.token, 'rates', many(8, PRICE)).expect(200);
    await put(p.token, 'rates', many(9, PRICE)).expect(400);
    await put(p.token, 'rates', { items: [{ ...PRICE, amount_max_paise: 1 }] }).expect(400);
    await put(p.token, 'qualifications', { items: [{ ...DIPLOMA, checked: true }] }).expect(400);
    const now = await mine(p.token);
    expect([now.qualifications.length, now.rates.length]).toEqual([10, 8]);
  });

  it('write audit rows that count and never quote', async () => {
    const p = await pro('Quiet Audit');
    await saved(p.token, 'logo', { file_id: await coverFile(p.token) });
    await saved(p.token, 'qualifications', { items: [DEGREE] });
    await saved(p.token, 'rates', {
      items: [{ basis: 'per_day', amount_min_paise: 98_765, note: 'Secret note' }],
    });
    const rows = await h.db.sql<{ action: string; row: string }[]>`
      SELECT action, audit_log::text AS row FROM audit_log
       WHERE entity_id = ${p.proId} AND action ~ '^professional[.](logo|qualifications|rates)_update$'
       ORDER BY id`;
    expect(rows.map((r) => r.action)).toEqual([
      'professional.logo_update',
      'professional.qualifications_update',
      'professional.rates_update',
    ]);
    for (const text of [DEGREE.title, DEGREE.institution, 'Secret note', '98765'])
      expect(rows.map((r) => r.row).join()).not.toContain(text);
  });
});

describe('the logo', () => {
  it('must be an own, approved cover file', async () => {
    const p = await pro('Logo Rules');
    const other = await pro('Logo Other');
    const refused = await put(p.token, 'logo', { file_id: await coverFile(other.token) });
    expect(refused.status).toBe(400);
    expect(fieldsOf(refused.body)[0]!.rule).toBe('not_own_cover_file');
    const held = await put(p.token, 'logo', { file_id: await coverFile(p.token, 'pending') });
    expect([held.status, errorOf(held.body).code]).toEqual([422, 'FILE_NOT_READY']);
    const photo = await kit.files.portfolioFile(p.token);
    await put(p.token, 'logo', { file_id: photo }).expect(400);
  });

  it('is never the same file as the profile image, set from either side', async () => {
    const p = await pro('Two Images');
    const [cover, logo] = [await coverFile(p.token), await coverFile(p.token)];
    const patch = (body: object) => request(server()).patch(ME).set(bearer(p.token)).send(body);
    await patch({ cover_file_id: cover }).expect(statusWithBody(200));
    const asLogo = await put(p.token, 'logo', { file_id: cover });
    expect([asLogo.status, fieldsOf(asLogo.body)[0]!.rule]).toEqual([400, 'already_used']);
    await saved(p.token, 'logo', { file_id: logo });
    const asCover = await patch({ cover_file_id: logo });
    expect([asCover.status, fieldsOf(asCover.body)[0]!.rule]).toEqual([400, 'already_used']);
  });

  it('cannot be deleted while in use; replacing or removing it retires the old file', async () => {
    const p = await pro('Logo In Use');
    const [first, second] = [await coverFile(p.token), await coverFile(p.token)];
    const remove = (id: string) =>
      request(server()).delete(`/api/v1/files/${id}`).set(bearer(p.token));
    await saved(p.token, 'logo', { file_id: first });
    const res = await remove(first);
    expect([res.status, errorOf(res.body)]).toMatchObject([
      409,
      { code: 'FILE_IN_USE', details: { used_as: 'logo' } },
    ]);
    const gone = async (id: string) =>
      (
        await h.db.sql<{ gone: boolean }[]>`
          SELECT deleted_at IS NOT NULL AS gone FROM files WHERE id = ${id}`
      )[0]!.gone;
    await saved(p.token, 'logo', { file_id: first });
    expect(await gone(first)).toBe(false);
    await saved(p.token, 'logo', { file_id: second });
    expect([await gone(first), await gone(second)]).toEqual([true, false]);
    expect((await saved(p.token, 'logo', { file_id: null })).logo).toBeNull();
    expect(await gone(second)).toBe(true);
  });

  it('is served by the public image address while the professional is public', async () => {
    const p = await pro('Logo Address');
    const logo = await coverFile(p.token);
    await image(logo).expect(404);
    await saved(p.token, 'logo', { file_id: logo });
    expect((await shown(p.slug)).logo).toMatchObject({
      file_id: logo,
      alt: 'Logo of Logo Address',
    });
    expect((await image(logo)).status).toBeLessThan(400);
  });

  it('its address stops when the professional is hidden, and when staff remove the image', async () => {
    const p = await pro('Logo Stops');
    const logo = await coverFile(p.token);
    await saved(p.token, 'logo', { file_id: logo });
    await h.db.sql`UPDATE professionals SET listing_hidden_at = now(),
      listing_hidden_by_staff_id = (SELECT id FROM staff LIMIT 1) WHERE id = ${p.proId}`;
    await image(logo).expect(404);
    await h.db.sql`UPDATE professionals SET listing_hidden_at = NULL,
      listing_hidden_by_staff_id = NULL WHERE id = ${p.proId}`;
    expect((await image(logo)).status).toBeLessThan(400);
    await h.db.sql`UPDATE files SET moderation_status = 'removed' WHERE id = ${logo}`;
    await image(logo).expect(404);
    expect((await shown(p.slug)).logo).toBeNull();
    expect((await mine(p.token)).logo).toEqual({ file_id: logo, url: null });
  });
});

describe('typical prices', () => {
  it('have one list of bases in the contract and in the rules', () => {
    expect(ProfessionalRateBasis.options).toEqual([...PROFESSIONAL_RATE_BASES]);
  });

  it('refuse a basis none of my trades uses, and save nothing', async () => {
    const p = await pro('Wrong Basis');
    await saved(p.token, 'rates', { items: [PRICE] });
    const res = await put(p.token, 'rates', {
      items: [PRICE, { basis: 'per_point', amount_min_paise: 50_000 }],
    });
    expect(res.status).toBe(400);
    expect(fieldsOf(res.body)).toEqual([{ path: 'items.1.basis', rule: 'basis_not_for_trade' }]);
    expect((await mine(p.token)).rates).toHaveLength(1);
  });

  it('leave with the trade they belonged to', async () => {
    const p = await pro('Trade Changer', { live: false });
    await saved(p.token, 'rates', {
      items: [PRICE, { basis: 'per_piece', amount_min_paise: 900_000 }],
    });
    await request(server())
      .post(`${ME}/categories`)
      .set(bearer(p.token))
      .send({ primary_category_id: await kit.categoryId('painters'), additional_category_ids: [] })
      .expect(statusWithBody(200));
    const now = await mine(p.token);
    expect(now.rate_bases).toEqual(['per_sqft', 'per_room']);
    expect(now.rates.map((r) => r.basis)).toEqual(['per_sqft']);
  });
});

describe('GET /professionals/{slug}/extras', () => {
  it('shows what the professional stated, with no id, staff name or date', async () => {
    const p = await pro('Public Extras');
    expect(await shown(p.slug)).toEqual({ logo: null, qualifications: [], rates: [] });
    await saved(p.token, 'qualifications', { items: [DEGREE] });
    await saved(p.token, 'rates', { items: [PRICE] });
    expect(await shown(p.slug)).toEqual({
      logo: null,
      qualifications: [{ ...DEGREE, checked: false }],
      rates: [{ ...PRICE, note: null }],
    });
  });

  it('answers the same 404 as the profile when hidden, suspended, unverified or closing', async () => {
    const p = await pro('Not Public');
    await saved(p.token, 'qualifications', { items: [DEGREE] });
    const set = {
      hidden: h.db.sql`UPDATE professionals SET listing_hidden_at = now(),
      listing_hidden_by_staff_id = (SELECT id FROM staff LIMIT 1) WHERE id = ${p.proId}`,
      unverified: h.db.sql`UPDATE professionals SET listing_hidden_at = NULL,
        listing_hidden_by_staff_id = NULL, verification_status = 'suspended' WHERE id = ${p.proId}`,
      suspended: h.db.sql`WITH v AS (UPDATE professionals SET verification_status = 'verified'
          WHERE id = ${p.proId}) UPDATE users SET status = 'suspended', suspended_at = now(), suspension_reason_code = 'other' WHERE id = ${p.userId}`,
      closing: h.db.sql`UPDATE users SET status = 'deletion_pending' WHERE id = ${p.userId}`,
    };
    const open: string[] = [];
    for (const [why, change] of Object.entries(set)) {
      await change;
      const [extras, profile] = [
        await publicRaw(p.slug),
        await request(server()).get(`/api/v1/professionals/${p.slug}`),
      ];
      expect(profile.status, why).toBe(404);
      if (extras.status !== 404) open.push(why);
      else expect(errorOf(extras.body).code).toBe(errorOf(profile.body).code);
    }
    expect(open).toEqual([]);
    await h.db.sql`UPDATE users SET status = 'active' WHERE id = ${p.userId}`;
    expect((await shown(p.slug)).qualifications).toHaveLength(1);
    await publicRaw('nobody-here').expect(404);
    await publicRaw('Not A Slug').expect(404);
  });

  it('answers 404 with the profile when the only trade is switched off', async () => {
    const p = await pro('Trade Off', { primary: 'lighting' });
    await publicRaw(p.slug).expect(200);
    await h.db.sql`UPDATE categories SET status = 'inactive' WHERE slug = 'lighting'`;
    await request(server()).get(`/api/v1/professionals/${p.slug}`).expect(404);
    await publicRaw(p.slug).expect(404);
    await h.db.sql`UPDATE categories SET status = 'active' WHERE slug = 'lighting'`;
  });

  it('answers 404 with the profile for an architect whose registration is not checked', async () => {
    const p = await pro('Unchecked Architect', { primary: 'architects' });
    await request(server()).get(`/api/v1/professionals/${p.slug}`).expect(404);
    await publicRaw(p.slug).expect(404);
    await h.db.sql`UPDATE professionals SET coa_checked_at = now() WHERE id = ${p.proId}`;
    await request(server()).get(`/api/v1/professionals/${p.slug}`).expect(200);
    await publicRaw(p.slug).expect(200);
  });

  it('moves a previous slug to the current one', async () => {
    const p = await pro('Moved Slug');
    await h.db.sql`UPDATE professionals SET previous_slugs = '{extras-old}' WHERE id = ${p.proId}`;
    const res = await publicRaw('extras-old').expect(301);
    expect(res.headers.location).toBe(`/api/v1/professionals/${p.slug}/extras`);
    expect(CanonicalSlug.parse(res.body).canonical_slug).toBe(p.slug);
  });
});

describe('the marketplace revision', () => {
  it('moves on each write, and on a staff check', async () => {
    const p = await pro('Revision Mover');
    const logo = await coverFile(p.token);
    let last = await revision();
    const still: string[] = [];
    const moved = async (what: string, change: () => Promise<unknown>) => {
      await change();
      const now = await revision();
      if (now === last) still.push(what);
      last = now;
    };
    await moved('logo', () => saved(p.token, 'logo', { file_id: logo }));
    await moved('qualifications', () => saved(p.token, 'qualifications', { items: [DEGREE] }));
    await moved('rates', () => saved(p.token, 'rates', { items: [PRICE] }));
    const [q] = (await mine(p.token)).qualifications;
    await moved('check', () => check('ops', p.proId, q!.id, { checked: true }).expect(200));
    await moved(
      'logo removed by staff',
      () => h.db.sql`UPDATE files SET moderation_status = 'removed' WHERE id = ${logo}`,
    );
    expect(still).toEqual([]);
  });
});

describe('a staff check of a qualification', () => {
  const withDegree = async (name: string) => {
    const p = await pro(name);
    const [q] = (await saved(p.token, 'qualifications', { items: [DEGREE, DIPLOMA] }))
      .qualifications;
    return { ...p, q: q! };
  };

  it('marks and unmarks it, with a reason and an audit row that does not quote it', async () => {
    const p = await withDegree('Check Marked');
    await check('ops', p.proId, p.q.id, { checked: true }, null).expect(400);
    const marked = AdminQualification.parse(
      (await check('ops', p.proId, p.q.id, { checked: true }).expect(statusWithBody(200))).body,
    );
    expect(marked).toMatchObject({ ...DEGREE, checked_by: 'Staff Person' });
    expect(marked.checked_at).not.toBeNull();
    expect((await shown(p.slug)).qualifications.map((x) => x.checked)).toEqual([true, false]);
    const again = await check('ops', p.proId, p.q.id, { checked: true });
    expect([again.status, errorOf(again.body).code]).toEqual([409, 'INVALID_STATE']);
    await check('ops', p.proId, p.q.id, { checked: false }).expect(200);
    expect((await mine(p.token)).qualifications[0]!.checked).toBe(false);
    const rows = await h.db.sql<{ action: string; reason: string; row: string }[]>`
      SELECT action, reason, audit_log::text AS row FROM audit_log
       WHERE entity_id = ${p.proId} AND action LIKE 'professional.qualification\\_%' ORDER BY id`;
    expect(rows.map((r) => [r.action, r.reason])).toEqual([
      ['professional.qualification_check', REASON],
      ['professional.qualification_uncheck', REASON],
    ]);
    expect(rows[0]!.row).toContain(p.q.id);
    expect(rows.map((r) => r.row).join()).not.toContain(DEGREE.title);
  });

  it('is refused to support, on an own account, and for an entry of someone else', async () => {
    const p = await withDegree('Check Refused');
    const other = await withDegree('Check Other');
    const support = await check('support', p.proId, p.q.id, { checked: true });
    expect([support.status, errorOf(support.body).code]).toEqual([403, 'STAFF_ROLE_REQUIRED']);
    await check('ops', p.proId, other.q.id, { checked: true }).expect(404);
    await check('ops', p.proId, MADE_UP, { checked: true }).expect(404);
    await h.db.sql`UPDATE users SET email = 'ops@tatva.test', email_verified_at = now()
      WHERE id = ${p.userId}`;
    const own = await check('ops', p.proId, p.q.id, { checked: true });
    expect(errorOf(own.body).code).toBe('SELF_ACTION_NOT_ALLOWED');
    expect((await mine(p.token)).qualifications[0]!.checked).toBe(false);
    await h.db.sql`UPDATE users SET email = NULL, email_verified_at = NULL WHERE id = ${p.userId}`;
  });

  it('is not given to words that changed after staff read them', async () => {
    const p = await withDegree('Check Raced');
    const [seen] = (await recordOf(p.proId)).qualifications;
    await saved(p.token, 'qualifications', {
      items: [{ ...DEGREE, title: 'Doctor of Architecture', id: p.q.id }],
    });
    const res = await check('ops', p.proId, p.q.id, {
      checked: true,
      if_updated_at: seen!.updated_at,
    });
    expect([res.status, errorOf(res.body).details]).toMatchObject([409, { reason: 'changed' }]);
    const [now] = (await recordOf(p.proId)).qualifications;
    await check('ops', p.proId, p.q.id, {
      checked: true,
      if_updated_at: now!.updated_at,
    }).expect(200);
  });

  it('is lost when the owner edits any of the words', async () => {
    const p = await withDegree('Check Cleared');
    const kept: string[] = [];
    let words: Record<string, unknown> = { ...DEGREE };
    for (const [field, value] of Object.entries({
      title: 'Master of Architecture',
      kind: 'certificate',
      institution: null,
      year: 2016,
    })) {
      await check('ops', p.proId, p.q.id, { checked: true }).expect(statusWithBody(200));
      words = { ...words, [field]: value };
      const now = await saved(p.token, 'qualifications', { items: [{ ...words, id: p.q.id }] });
      if (now.qualifications[0]!.checked) kept.push(field);
      if (now.qualifications[0]!.checked)
        await check('ops', p.proId, p.q.id, { checked: false }).expect(200);
    }
    expect(kept).toEqual([]);
  });

  it('stays through a new order and a new neighbour', async () => {
    const p = await withDegree('Check Kept');
    await check('ops', p.proId, p.q.id, { checked: true }).expect(200);
    const now = await saved(p.token, 'qualifications', {
      items: [DIPLOMA, { ...DEGREE, id: p.q.id }],
    });
    expect(now.qualifications.map((x) => [x.title, x.checked])).toEqual([
      [DIPLOMA.title, false],
      [DEGREE.title, true],
    ]);
  });
});

describe('the declaration', () => {
  const stored = (proId: string) => h.db.sql<{ version: string; case_id: string }[]>`
    SELECT version, case_id FROM professional_declarations WHERE professional_id = ${proId}
     ORDER BY accepted_at`;
  const declaration = { version: PROFESSIONAL_DECLARATION.version };

  it('is stored with a submission and a resubmission, and staff see it', async () => {
    const p = await kit.professional('Declared Person');
    const body = await kit.body(p.token);
    await kit.submit(p.token, { ...body, declaration }).expect(statusWithBody(201));
    const [kase] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM verification_cases WHERE professional_id = ${p.proId}`;
    expect(await stored(p.proId)).toEqual([{ ...declaration, case_id: kase!.id }]);

    const [doc] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM verification_documents WHERE case_id = ${kase!.id}`;
    await kit.sendBack(kase!.id, { documents: [doc!.id] });
    await kit
      .resubmit(p.token, {
        documents: [{ replaces_document_id: doc!.id, file_id: await kit.photo(p.token) }],
        references: [],
        declaration,
      })
      .expect(statusWithBody(200));
    expect(await stored(p.proId)).toHaveLength(2);
    expect((await recordOf(p.proId)).declarations).toMatchObject([
      { ...declaration, case_id: kase!.id },
      { ...declaration, case_id: kase!.id },
    ]);
  });

  it('is not needed by an installed app, whose submission stores none', async () => {
    const p = await kit.professional('Older App');
    await kit.submit(p.token, await kit.body(p.token)).expect(statusWithBody(201));
    expect(await stored(p.proId)).toEqual([]);
    expect((await recordOf(p.proId)).declarations).toEqual([]);
  });

  it('of an unknown version is refused, and nothing is submitted', async () => {
    const p = await kit.professional('Unknown Words');
    const body = await kit.body(p.token);
    const res = await kit.submit(p.token, { ...body, declaration: { version: 'made-up' } });
    expect(res.status).toBe(400);
    expect(fieldsOf(res.body)).toEqual([{ path: 'declaration.version', rule: 'unknown_version' }]);
    expect(
      await h.db.sql`SELECT 1 FROM verification_cases WHERE professional_id = ${p.proId}`,
    ).toHaveLength(0);
  });
});

describe('the staff record', () => {
  it('carries the logo, qualifications with their checks, and prices', async () => {
    const p = await pro('Full Record');
    const logo = await coverFile(p.token);
    await saved(p.token, 'logo', { file_id: logo });
    await saved(p.token, 'qualifications', { items: [DEGREE] });
    await saved(p.token, 'rates', { items: [PRICE] });
    expect(await recordOf(p.proId)).toMatchObject({
      logo_file_id: logo,
      qualifications: [{ ...DEGREE, checked_at: null, checked_by: null }],
      rates: [{ ...PRICE, note: null }],
      declarations: [],
    });
  });
});
