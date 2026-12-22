import { setTimeout as wait } from 'node:timers/promises';
import {
  AdminProfessionalList,
  AdminProfessionalNote,
  type AdminProfessionalListItem,
  AdminProfessionalRecord,
  AdminProfessionalSummary,
  AdminVerificationCase,
  CLIENT_FEATURE,
  DiscoveryRevision,
  HEADER,
  ProfessionalList,
  ProfessionalStandingResult,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { REVISION_MEMO_MS } from '../src/modules/discovery/revision.service';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { errorOf, statusWithBody } from './portfolio';
import { ADMIN_ORIGIN, staffSession, type StaffRole } from './staff-session';
import { GSTIN, REF_A, verificationKit } from './verification';

/**
 * The professional marketplace, end to end through the real routes (TATVA-DOCS/51 build spec A to C
 * and E): a person registers and submits, staff decide, and the marketplace and its revision follow.
 * Nothing here writes a verification status to the database.
 */
let h: Harness;
let kit: ReturnType<typeof verificationKit>;
type Who = StaffRole | 'ops2';
const cookies: Partial<Record<Who, string>> = {};
const server = () => h.app.getHttpServer();
const ADMIN = '/api/v1/admin';
const MADE_UP = '7d0b8b1e-1c1a-4d2a-9a55-6f0f1f1f1f1f';
const REASON = 'Checked against the public register';
const enc = encodeURIComponent;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  kit = verificationKit(h, '97790');
  await h.db.sql`UPDATE settings SET value = jsonb_set(value, '{per_ip_hour}', '1000')
    WHERE key = 'auth.otp'`;
  for (const [who, role] of [
    ['super_admin', 'super_admin'],
    ['ops', 'ops'],
    ['ops2', 'ops'],
    ['support', 'support'],
  ] as const)
    cookies[who] = await staffSession(h, `${who}@tatva.test`, role);
});
afterAll(async () => {
  await h?.close();
});
const clearLimits = async () => {
  const keys = await h.valkey.keys('rl:*');
  if (keys.length) await h.valkey.del(...keys);
};
beforeEach(clearLimits);

const act = (
  who: Who,
  path: string,
  body: object,
  reason: string | null = REASON,
  method: 'post' | 'patch' = 'post',
) => {
  const http = request(server());
  const r = http[method](`${ADMIN}${path}`)
    .set('Cookie', cookies[who]!)
    .set('Origin', ADMIN_ORIGIN);
  return (reason === null ? r : r.set('X-Action-Reason', enc(reason))).send(body);
};
const look = (who: Who, path: string, reason: string | null = REASON) => {
  const r = request(server()).get(`${ADMIN}${path}`).set('Cookie', cookies[who]!);
  return reason === null ? r : r.set('X-Access-Reason', enc(reason));
};
const recordOf = async (proId: string, who: Who = 'ops') =>
  AdminProfessionalRecord.parse((await look(who, `/professionals/${proId}`).expect(200)).body);
const search = async (body: object) =>
  AdminProfessionalList.parse(
    (await act('ops', '/professionals/search', body, null).expect(200)).body,
  );
const summary = async () =>
  AdminProfessionalSummary.parse(
    (await look('ops', '/professionals/summary', null).expect(200)).body,
  );

const listed = async (proId: string, query = '') =>
  ProfessionalList.parse(
    (await request(server()).get(`/api/v1/professionals?limit=50${query}`).expect(200)).body,
  ).data.some((c) => c.id === proId);
const found = async (proId: string, q: string) =>
  ProfessionalList.parse(
    (await request(server()).post('/api/v1/professionals/search').send({ q }).expect(200)).body,
  ).data.some((c) => c.id === proId);
const profileStatus = async (slug: string) =>
  (await request(server()).get(`/api/v1/professionals/${slug}`)).status;

/** The value a phone would see next: past the shared memo. */
async function revision(): Promise<string> {
  await wait(REVISION_MEMO_MS + 50);
  const res = await request(server()).get('/api/v1/discovery/revision').expect(200);
  expect(res.headers['cache-control']).toBe('no-store');
  return DiscoveryRevision.parse(res.body).revision;
}

async function submitted(name: string, primary?: string) {
  await clearLimits();
  const pro = await kit.professional(name, { primary });
  await kit.submit(pro.token, await kit.body(pro.token)).expect(statusWithBody(201));
  const [row] = await h.db.sql<{ id: string; slug: string; user_id: string }[]>`
    SELECT vc.id, pr.slug, pr.user_id FROM verification_cases vc
      JOIN professionals pr ON pr.id = vc.professional_id WHERE pr.id = ${pro.proId}`;
  // J-12 is a worker job: its outcome for the photos is written here, nothing about the decision is.
  const files = await h.db.sql<{ id: string }[]>`
    SELECT file_id AS id FROM verification_documents WHERE case_id = ${row!.id}`;
  for (const f of files) await kit.files.processed(f.id, 'approved');
  await h.db.sql`UPDATE files SET moderation_status = 'not_applicable'
    WHERE id IN ${h.db.sql(files.map((f) => f.id))}`;
  return { ...pro, caseId: row!.id, slug: row!.slug, userId: row!.user_id };
}

/** Staff check every document and reference, then approve: the console's own calls. */
async function approve(caseId: string, coa = false) {
  const c = AdminVerificationCase.parse(
    (await look('ops', `/verifications/${caseId}`).expect(200)).body,
  );
  for (const d of c.documents)
    await act(
      'ops',
      `/verifications/${caseId}/documents/${d.id}`,
      { status: 'accepted' },
      REASON,
      'patch',
    ).expect(statusWithBody(200));
  for (const r of c.references)
    await act(
      'ops',
      `/verifications/${caseId}/references/${r.index}`,
      { outcome: 'confirmed' },
      REASON,
      'patch',
    ).expect(statusWithBody(200));
  if (coa)
    await act('ops', `/verifications/${caseId}/coa-check`, {
      result: 'match',
      checked_on: new Date().toISOString().slice(0, 10),
    }).expect(statusWithBody(200));
  await act('ops', `/verifications/${caseId}/decision`, { outcome: 'verified' }).expect(
    statusWithBody(200),
  );
}
async function live(name: string) {
  const p = await submitted(name);
  await approve(p.caseId);
  return p;
}

describe('approval puts a professional in the marketplace', () => {
  it('is absent until staff approve, then listed, searchable and open, and the revision moves', async () => {
    const p = await submitted('Anaya Joinery');
    const before = await revision();
    expect(await listed(p.proId)).toBe(false);
    expect(await found(p.proId, 'Anaya')).toBe(false);
    expect(await profileStatus(p.slug)).toBe(404);
    expect(await recordOf(p.proId)).toMatchObject({
      stage: 'pending',
      listing: { live: false, blockers: ['waiting_for_review'] },
    });

    await look('ops', `/verifications/${p.caseId}`).expect(200);
    expect((await recordOf(p.proId)).stage).toBe('under_review');
    expect(await revision()).toBe(before);

    await approve(p.caseId);
    expect(await listed(p.proId)).toBe(true);
    expect(await found(p.proId, 'Anaya')).toBe(true);
    expect(await profileStatus(p.slug)).toBe(200);
    expect(await revision()).not.toBe(before);
    expect(await recordOf(p.proId)).toMatchObject({
      stage: 'live',
      listing: { live: true, blockers: [] },
    });
  });

  it('a second decision answers 409 and changes nothing', async () => {
    const p = await live('Second Decision');
    const res = await act('ops2', `/verifications/${p.caseId}/decision`, {
      outcome: 'rejected',
      reason_code: 'document_mismatch',
      note: 'The name does not match.',
    }).expect(409);
    expect(errorOf(res.body).code).toBeTruthy();
    expect(await listed(p.proId)).toBe(true);
  });

  it('a professional cannot list themself, by field or by staff route', async () => {
    const p = await submitted('Self Lister');
    for (const body of [
      { verification_status: 'verified' },
      { listing_hidden_at: null },
      { public: true },
    ])
      await request(server())
        .patch('/api/v1/professionals/me')
        .set(bearer(p.token))
        .send(body)
        .expect(400);
    for (const [path, body] of [
      [`/professionals/${p.proId}/listing`, { action: 'show' }],
      [`/professionals/${p.proId}/verification-status`, { action: 'reinstate' }],
      [`/verifications/${p.caseId}/decision`, { outcome: 'verified' }],
    ] as const)
      await request(server())
        .post(`${ADMIN}${path}`)
        .set(bearer(p.token))
        .set('Origin', ADMIN_ORIGIN)
        .set('X-Action-Reason', enc(REASON))
        .send(body)
        .expect(401);
    expect(await listed(p.proId)).toBe(false);
  });

  it('works for all 16 active categories, Furniture included, the architect with a COA check', async () => {
    const slugs = (
      await h.db.sql<{ slug: string }[]>`
        SELECT slug FROM categories WHERE status = 'active' ORDER BY sort_order`
    ).map((c) => c.slug);
    expect(slugs).toHaveLength(16);
    expect(slugs).toContain('furniture');
    expect(slugs).toContain('architects');
    const missing: string[] = [];
    for (const slug of slugs) {
      const p = await submitted(`Trade ${slug.replace(/[^a-z]+/g, ' ')}`.slice(0, 40), slug);
      if (await listed(p.proId, `&category=${slug}`)) missing.push(`${slug} listed too early`);
      await approve(p.caseId, slug === 'architects');
      if (!(await listed(p.proId, `&category=${slug}`))) missing.push(slug);
    }
    expect(missing).toEqual([]);
  }, 400_000);
});

describe('taking a professional out of the marketplace', () => {
  const gone = async (p: { proId: string; slug: string }, name: string) => {
    expect(await listed(p.proId)).toBe(false);
    expect(await found(p.proId, name)).toBe(false);
    expect(await profileStatus(p.slug)).toBe(404);
  };

  it('hides and shows the listing, audited, and tells the member nothing is wrong', async () => {
    const p = await live('Hidden Hands');
    const r0 = await revision();
    const path = `/professionals/${p.proId}/listing`;
    expect((await act('ops', path, { action: 'hide' }, null).expect(400)).body).toBeTruthy();
    const hidden = ProfessionalStandingResult.parse(
      (await act('ops', path, { action: 'hide' }).expect(200)).body,
    );
    expect(hidden).toMatchObject({
      verification_status: 'verified',
      live: false,
      blockers: ['listing_hidden'],
    });
    await gone(p, 'Hidden');
    const r1 = await revision();
    expect(r1).not.toBe(r0);
    await act('ops2', path, { action: 'hide' }).expect(409);
    expect(await kit.self(p.token)).toMatchObject({
      verification_status: 'verified',
      public: false,
      public_reason: null,
    });
    expect(await recordOf(p.proId)).toMatchObject({
      stage: 'hidden',
      listing: { hidden_by: 'Staff Person' },
    });

    const shown = ProfessionalStandingResult.parse(
      (await act('ops', path, { action: 'show' }).expect(200)).body,
    );
    expect(shown).toMatchObject({ live: true, blockers: [], listing_hidden_at: null });
    expect(await listed(p.proId)).toBe(true);
    expect(await revision()).not.toBe(r1);
    const audits = await h.db.sql<{ action: string; reason: string }[]>`
      SELECT action, reason FROM audit_log WHERE entity_id = ${p.proId}
        AND action IN ('professional.listing_hide', 'professional.listing_show') ORDER BY id`;
    expect(audits.map((a) => [a.action, a.reason])).toEqual([
      ['professional.listing_hide', REASON],
      ['professional.listing_show', REASON],
    ]);
  });

  it('suspends and reinstates verification, never by the same person', async () => {
    const p = await live('Paused Painter');
    const r0 = await revision();
    const path = `/professionals/${p.proId}/verification-status`;
    const revoke = { action: 'revoke', reason_code: 'fraud_suspected' };
    await act('ops', path, revoke, 'short').expect(400);
    expect(
      ProfessionalStandingResult.parse((await act('ops', path, revoke).expect(200)).body),
    ).toMatchObject({ live: false, blockers: ['verification_suspended'] });
    await gone(p, 'Paused');
    const r1 = await revision();
    expect(r1).not.toBe(r0);
    await act('ops2', path, revoke).expect(409);
    expect((await recordOf(p.proId)).verification_suspension).toMatchObject({
      reason_code: 'fraud_suspected',
      staff_name: 'Staff Person',
      by_you: true,
    });
    expect((await recordOf(p.proId, 'ops2')).verification_suspension!.by_you).toBe(false);

    await act('ops', path, { action: 'reinstate' }, 'short').expect(400);
    const own = await act('ops', path, { action: 'reinstate' });
    expect(errorOf(own.body).code).toBe('SELF_ACTION_NOT_ALLOWED');
    expect(await listed(p.proId)).toBe(false);
    await act('ops2', path, { action: 'reinstate' }).expect(200);
    expect(await listed(p.proId)).toBe(true);
    expect(await profileStatus(p.slug)).toBe(200);
    expect(await revision()).not.toBe(r1);
    const audits = await h.db.sql<{ action: string }[]>`
      SELECT action FROM audit_log WHERE entity_id = ${p.proId}
        AND action IN ('verification.revoke', 'verification.reinstate') ORDER BY id`;
    expect(audits.map((a) => a.action)).toEqual(['verification.revoke', 'verification.reinstate']);
  });

  it('a suspended account and a deletion request both leave the marketplace', async () => {
    const a = await live('Account Closed');
    const r0 = await revision();
    await act('ops', `/users/${a.userId}/suspend`, {
      reason_code: 'spam',
      note: 'Repeated spam in conversations',
    }).expect(statusWithBody(200));
    await gone(a, 'Account');
    expect(await revision()).not.toBe(r0);
    expect(await recordOf(a.proId)).toMatchObject({
      stage: 'suspended',
      account_status: 'suspended',
      listing: { blockers: ['account_suspended'] },
    });

    const d = await live('Leaving Soon');
    await h.db.sql`UPDATE users SET status = 'deletion_pending' WHERE id = ${d.userId}`;
    await gone(d, 'Leaving');
    expect((await recordOf(d.proId)).listing.blockers).toEqual(['account_closing']);
  });

  it('refuses staff acting on their own member account', async () => {
    const p = await live('Own Account');
    await h.db.sql`UPDATE users SET email = 'ops@tatva.test', email_verified_at = now()
      WHERE id = ${p.userId}`;
    const hide = await act('ops', `/professionals/${p.proId}/listing`, { action: 'hide' });
    expect(errorOf(hide.body).code).toBe('SELF_ACTION_NOT_ALLOWED');
    const revoke = await act('ops', `/professionals/${p.proId}/verification-status`, {
      action: 'revoke',
      reason_code: 'fraud_suspected',
    });
    expect(errorOf(revoke.body).code).toBe('SELF_ACTION_NOT_ALLOWED');
    expect(await listed(p.proId)).toBe(true);
  });
});

describe('the staff register', () => {
  it('counts and filters by the same question, and pages without losing a row', async () => {
    const counts = await summary();
    expect(counts.registered).toBeGreaterThan(5);
    for (const stage of ['pending', 'live', 'hidden', 'suspended', 'approved'] as const) {
      const ids = new Set<string>();
      let cursor: string | undefined;
      do {
        const page = await search({ stage, limit: 3, ...(cursor ? { cursor } : {}) });
        for (const row of page.data) ids.add(row.id);
        cursor = page.next_cursor ?? undefined;
      } while (cursor);
      expect(ids.size, stage).toBe(counts[stage]);
    }
  });

  it('filters by an item the published minimum misses, read live (HZ-02)', async () => {
    const p = await live('Minimum Filter Studio');
    const has = async (missing: string) =>
      (await search({ name: 'Minimum Filter', missing })).data.some((r) => r.id === p.proId);
    await h.db.sql`UPDATE professionals SET headline = 'too short', budget_bands = '{}',
                     languages = '{}' WHERE id = ${p.proId}`;
    const before = await h.db
      .sql`SELECT profile_missing_items FROM professionals WHERE id = ${p.proId}`;
    expect(await has('headline')).toBe(true);
    expect(await has('language')).toBe(true);
    await h.db.sql`UPDATE professionals SET headline = 'Calm homes in small flats',
                     languages = '{hi}' WHERE id = ${p.proId}`;
    expect(await has('headline')).toBe(false);
    expect(await has('language')).toBe(false);
    expect(await has('budget_band')).toBe(true);
    // The stored onboarding codes, which installed apps read strictly, are untouched.
    expect(
      await h.db.sql`SELECT profile_missing_items FROM professionals WHERE id = ${p.proId}`,
    ).toEqual(before);
    await act('ops', '/professionals/search', { missing: 'score' }, null).expect(400);

    // The record names the same items, only to a console that reads the field.
    expect(await recordOf(p.proId)).not.toHaveProperty('minimum_missing');
    const record = AdminProfessionalRecord.parse(
      (
        await look('ops', `/professionals/${p.proId}`)
          .set(HEADER.clientFeatures, CLIENT_FEATURE.profileMinimum)
          .expect(200)
      ).body,
    );
    expect(record.minimum_missing).toContain('budget_band');
    expect(record.minimum_missing).not.toContain('headline');
  });

  it('pages over rows made in the same millisecond', async () => {
    const rows = (await search({ limit: 50 })).data;
    const ids = rows.slice(0, 4).map((r) => r.id);
    for (const [i, id] of ids.entries())
      await h.db.sql`UPDATE professionals
        SET created_at = '2026-01-01T00:00:00.000Z'::timestamptz + ${`${i} microseconds`}::interval
        WHERE id = ${id}`;
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await search({ limit: 1, ...(cursor ? { cursor } : {}) });
      seen.push(...page.data.map((r: AdminProfessionalListItem) => r.id));
      cursor = page.next_cursor ?? undefined;
    } while (cursor);
    expect(new Set(seen).size).toBe(seen.length);
    expect(ids.filter((id) => !seen.includes(id))).toEqual([]);
  });

  it('finds by name, trade and area, and treats % as a character', async () => {
    const p = await live('Meher Lakhani');
    const [row] = await h.db.sql<{ category: string; locality: string }[]>`
      SELECT pr.primary_category_id AS category, (SELECT id FROM localities LIMIT 1) AS locality
        FROM professionals pr WHERE pr.id = ${p.proId}`;
    await h.db.sql`INSERT INTO professional_localities (professional_id, locality_id)
      VALUES (${p.proId}, ${row!.locality})`;
    const ids = async (body: object) => (await search(body)).data.map((r) => r.id);
    expect(await ids({ name: 'meher lak' })).toEqual([p.proId]);
    expect(await ids({ name: '%%' })).toEqual([]);
    expect(await ids({ name: 'Meher', category_id: row!.category })).toEqual([p.proId]);
    expect(await ids({ name: 'Meher', category_id: MADE_UP })).toEqual([]);
    expect(await ids({ locality_id: row!.locality })).toEqual([p.proId]);
    const first = await search({ limit: 1 });
    await act(
      'ops',
      '/professionals/search',
      { limit: 1, stage: 'live', cursor: first.next_cursor },
      null,
    ).expect(400);
  });

  it('audits the record with its reason, and shows no full phone, GSTIN or reference', async () => {
    const p = await submitted('Record Reader');
    await look('ops', `/professionals/${p.proId}`, null).expect(400);
    const res = await look('ops', `/professionals/${p.proId}`).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const [user] = await h.db.sql<
      { phone: string }[]
    >`SELECT phone FROM users WHERE id = ${p.userId}`;
    const text = JSON.stringify(res.body);
    for (const secret of [user!.phone, user!.phone.slice(3), GSTIN, REF_A.phone, REF_A.name])
      expect(text).not.toContain(secret);
    const r = AdminProfessionalRecord.parse(res.body);
    expect(r.projects).toMatchObject([{ title: 'First project', status: 'draft', photos: 3 }]);
    expect(r.cases).toMatchObject([{ id: p.caseId, status: 'pending', review_started_at: null }]);
    expect(r.history.map((e) => e.action)).not.toContain('professional.read_private');
    expect(r.history.map((e) => e.action)).toContain('verification.submit');
    const audits = await h.db.sql<{ reason: string }[]>`SELECT reason FROM audit_log
      WHERE entity_id = ${p.proId} AND action = 'professional.read_private'`;
    expect(audits.map((a) => a.reason)).toEqual([REASON]);
    await look('ops', `/professionals/${MADE_UP}`).expect(404);
    await look('ops', '/professionals/not-a-uuid').expect(404);
  });

  it('keeps notes inside the console: not in the audit row, nor any member or public answer', async () => {
    const p = await live('Noted Person');
    const secret = 'Asked twice about the workshop address';
    const note = AdminProfessionalNote.parse(
      (await act('ops', `/professionals/${p.proId}/notes`, { body: secret }).expect(201)).body,
    );
    expect(note).toMatchObject({ body: secret, staff_name: 'Staff Person' });
    expect((await recordOf(p.proId)).notes).toEqual([note]);
    const [audit] = await h.db.sql<{ row: string }[]>`SELECT audit_log::text AS row FROM audit_log
      WHERE entity_id = ${p.proId} AND action = 'professional.note_add'`;
    expect(audit!.row).toContain(REASON);
    expect(audit!.row).not.toContain(secret);
    for (const path of [
      `/api/v1/professionals/${p.slug}`,
      '/api/v1/professionals?limit=50',
      '/api/v1/professionals/me',
      '/api/v1/professionals/me/dashboard',
      '/api/v1/professionals/me/verification',
    ]) {
      const res = await request(server()).get(path).set(bearer(p.token)).expect(200);
      expect(JSON.stringify(res.body)).not.toContain(secret);
    }
    await act('ops', `/professionals/${p.proId}/notes`, { body: '   ' }).expect(400);
    await act('ops', `/professionals/${MADE_UP}/notes`, { body: 'x' }).expect(404);
  });

  it('answers 403 to support on every route', async () => {
    const p = await submitted('Support Blocked');
    const base = `/professionals/${p.proId}`;
    for (const res of [
      await look('support', '/professionals/summary'),
      await act('support', '/professionals/search', {}),
      await look('support', base),
      await act('support', `${base}/notes`, { body: 'x' }),
      await act('support', `${base}/listing`, { action: 'hide' }),
      await act('support', `${base}/verification-status`, { action: 'reinstate' }),
      await act('support', `${base}/qualifications/${MADE_UP}/check`, { checked: true }),
    ]) {
      expect(res.status).toBe(403);
      expect(errorOf(res.body).code).toBe('STAFF_ROLE_REQUIRED');
    }
  });
});

describe('GET /discovery/revision', () => {
  it('is steady when nothing changes, and moves on a profile, trade, area or photo change', async () => {
    const p = await live('Moving Parts');
    const other = await submitted('Not Listed');
    let last = await revision();
    expect(await revision()).toBe(last);
    // Someone who is not listed changes nothing for homeowners.
    await request(server())
      .patch('/api/v1/professionals/me')
      .set(bearer(other.token))
      .send({ headline: 'Still waiting' })
      .expect(200);
    expect(await revision()).toBe(last);

    const moves: [string, () => Promise<unknown>][] = [
      [
        'headline',
        () =>
          request(server())
            .patch('/api/v1/professionals/me')
            .set(bearer(p.token))
            .send({ headline: 'Fitted wardrobes' })
            .expect(200),
      ],
      [
        'area added',
        () => h.db.sql`INSERT INTO professional_localities (professional_id, locality_id)
        SELECT ${p.proId}, id FROM localities LIMIT 1`,
      ],
      [
        'area removed',
        () => h.db.sql`DELETE FROM professional_localities WHERE professional_id = ${p.proId}`,
      ],
      ['project published', () => kit.published(p.token)],
    ];
    for (const [what, change] of moves) {
      await clearLimits();
      await change();
      const next = await revision();
      expect(next, what).not.toBe(last);
      last = next;
    }
  });
});
