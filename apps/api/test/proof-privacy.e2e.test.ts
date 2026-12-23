import { ProfessionalClaimList, ProfessionalProfile } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';

/**
 * Batch 1 lane B (HZ-03, HZ-05, HZ-07): the reads under a public profile follow the profile's own
 * rules. A blocked pair sees none of them, the old "COA checked" line never outlives the claim's
 * state, evidence is a private verification upload only, and resubmissions are limited.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let pro: { token: string; userId: string; proId: string };
let slug: string;
const server = () => h.app.getHttpServer();
const flags = ['mvx_pro_claims', 'mvx_profile_v2', 'mvx_reviews'] as const;
const setFlag = (name: string, enabled: boolean) =>
  h.db.sql`INSERT INTO settings (key, value, description)
           VALUES (${`features.${name}`}, ${JSON.stringify({ enabled })}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const get = (path: string, token?: string) => {
  const r = request(server()).get(`/api/v1/professionals/${slug}${path}`);
  return token ? r.set(bearer(token)) : r;
};
const put = (body: object) =>
  request(server()).put('/api/v1/professionals/me/claims').set(bearer(pro.token)).send(body);
const block = (blocker: string, blocked: string) =>
  h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${blocker}, ${blocked})`;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 9 });
  k = conversationKit(h, '9441');
  pro = await k.verifiedPro('Proof Privacy Studio');
  const [p] = await h.db.sql<
    { slug: string }[]
  >`SELECT slug FROM professionals WHERE id = ${pro.proId}`;
  slug = p!.slug;
  for (const f of flags) await setFlag(f, true);
  await h.valkey.flushdb();
});

afterAll(async () => {
  if (h) for (const f of flags) await setFlag(f, false);
  await h?.close();
});

describe('blocks on the profile sub-reads', () => {
  it('hides claims, page facts, extras and reviews from either side of a block, not from others', async () => {
    const blocker = await k.homeowner('Ira Shah', 'homeowner');
    const blocked = await k.homeowner('Dev Kapoor', 'homeowner');
    const other = await k.homeowner('Neha Bose', 'homeowner');
    await block(blocker.userId, pro.userId);
    await block(pro.userId, blocked.userId);
    for (const path of ['/claims', '/page', '/extras', '/reviews']) {
      await get(path, blocker.token).expect(404);
      await get(path, blocked.token).expect(404);
      await get(path, other.token).expect(200);
      await get(path).expect(200);
    }
    const signedIn = await get('/page', other.token).expect(200);
    expect(signedIn.headers['cache-control']).toBe('private, no-store');
  });
});

describe('claims', () => {
  it('takes only a private verification upload as evidence', async () => {
    const [cover] = await h.db.sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes)
      VALUES (${pro.userId}, 'cover', 'test/proof-privacy-cover.jpg', 'image/jpeg', 10)
      RETURNING id`;
    await put({ kind: 'award', value: 'Best studio', evidence_file_id: cover!.id }).expect(404);
    const [doc] = await h.db.sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes)
      VALUES (${pro.userId}, 'verification', 'test/proof-privacy-doc.jpg', 'image/jpeg', 10)
      RETURNING id`;
    await put({ kind: 'award', value: 'Best studio', evidence_file_id: doc!.id }).expect(200);
  });

  it('a rejected claim can be resubmitted 3 times in 30 days, then waits', async () => {
    await put({ kind: 'gstin', value: '27AAPFU0939F1ZV', submit: true }).expect(200);
    const reject = () => h.db.sql`
      UPDATE professional_claims SET state = 'rejected', reason_code = 'gstin_not_active'
       WHERE professional_id = ${pro.proId} AND kind = 'gstin'`;
    const again = () => put({ kind: 'gstin', value: '27AAPFU0939F1ZV', submit: true });
    for (let i = 0; i < 3; i++) {
      await reject();
      await again().expect(200);
    }
    await reject();
    await again().expect(429);
    await h.db.sql`UPDATE professional_claims SET resubmit_since = now() - interval '31 days'
                    WHERE professional_id = ${pro.proId} AND kind = 'gstin'`;
    await again().expect(200);
    const list = ProfessionalClaimList.parse(
      (
        await request(server())
          .get('/api/v1/professionals/me/claims')
          .set(bearer(pro.token))
          .expect(200)
      ).body,
    );
    expect(list.claims.find((c) => c.kind === 'gstin')!.state).toBe('submitted');
  });

  it('the older COA line hides while the COA claim is not verified', async () => {
    await h.db.sql`
      UPDATE professionals SET coa_registration_no = 'CA/2019/12345', coa_checked_at = now(),
             coa_checked_by_staff_id = (SELECT id FROM staff LIMIT 1)
       WHERE id = ${pro.proId}`;
    const profile = async () => ProfessionalProfile.parse((await get('').expect(200)).body);
    expect((await profile()).verification.coa_checked_at).not.toBeNull();
    await put({ kind: 'coa', value: 'CA/2020/54321', submit: true }).expect(200);
    const after = await profile();
    expect(after.verification.coa_checked_at).toBeNull();
    expect(after.verification.checks.map((c) => c.kind)).not.toContain('coa');
  });
});

describe('qualifications on the profile extras', () => {
  it('reads checked only while the matching claim is not waiting or refused', async () => {
    await staffSession(h, 'quals-proof@tatva.test', 'ops');
    await h.db.sql`
      INSERT INTO professional_qualifications (professional_id, kind, title, checked_at,
                                               checked_by_staff_id)
      VALUES (${pro.proId}, 'degree', 'B.Arch TEST', now(), (SELECT id FROM staff LIMIT 1))`;
    const checked = async () =>
      (
        (await get('/extras').expect(200)).body as { qualifications: { checked: boolean }[] }
      ).qualifications.map((q) => q.checked);
    expect(await checked()).toEqual([true]);
    await put({ kind: 'qualification', value: 'B.Arch TEST', submit: true }).expect(200);
    expect(await checked()).toEqual([false]);
    await h.db.sql`
      UPDATE professional_claims SET state = 'verified', decided_at = now(),
             decided_by_staff_id = (SELECT id FROM staff LIMIT 1)
       WHERE professional_id = ${pro.proId} AND kind = 'qualification'`;
    expect(await checked()).toEqual([true]);
  });
});

describe('private evidence (read side)', () => {
  it('only its owner and ops staff read a claim document, and staff reads are audited', async () => {
    const [doc] = await h.db.sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status,
                         moderation_status, exif_stripped, variants)
      VALUES (${pro.userId}, 'verification', 'test/proof-privacy-read.jpg', 'image/jpeg', 10, 'clean',
              'not_applicable', true, '{"original":"test/proof-privacy-read.jpg","display":"test/proof-privacy-read.jpg"}'::jsonb)
      RETURNING id`;
    await put({ kind: 'award', value: 'Read side', evidence_file_id: doc!.id }).expect(200);
    // The route exists and its owner gets the signed link, so the refusals below mean something.
    await request(server()).get(`/api/v1/files/${doc!.id}`).set(bearer(pro.token)).expect(302);
    const other = await k.homeowner('Sana Qureshi', 'homeowner');
    await request(server()).get(`/api/v1/files/${doc!.id}`).set(bearer(other.token)).expect(404);
    await request(server()).get(`/api/v1/files/${doc!.id}`).expect(404);
    const open = (cookie: string) =>
      request(server())
        .get(`/api/v1/admin/files/${doc!.id}`)
        .set('Cookie', cookie)
        .set('Origin', ADMIN_ORIGIN)
        .set('X-Access-Reason', encodeURIComponent('Checking a claim'));
    await open(await staffSession(h, 'support-proof@tatva.test', 'support')).expect(404);
    await open(await staffSession(h, 'ops-proof@tatva.test', 'ops')).expect(200);
    const [audit] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_log
       WHERE action = 'file.read_private' AND entity_id = ${doc!.id}`;
    expect(audit!.n).toBe(1);
    const gone = await request(server())
      .delete(`/api/v1/files/${doc!.id}`)
      .set(bearer(pro.token))
      .expect(409);
    expect(JSON.stringify(gone.body)).toContain('claim_evidence');
    const shown = await get('/claims').expect(200);
    expect(JSON.stringify(shown.body)).not.toContain(doc!.id);
    expect(JSON.stringify(shown.body)).not.toContain('proof-privacy-read');
  });
});
