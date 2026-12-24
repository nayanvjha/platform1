import { ProfessionalClaimList, PublicClaims, StaffClaimList } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RouteCatalogue } from '../src/common/access/route-catalogue';
import { indiaDate } from '../src/modules/professionals/claims-store';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';
import { verificationKit } from './verification';

/**
 * HZ-03 part 2: homeowners read verified and self-declared claims on a new public route (never a
 * rejected claim, a COA number, a GSTIN, a file or a staff identity); staff read the case's claims
 * checklist, audited; a COA number or GSTIN changed in Edit profile takes its verified claim back to
 * waiting (FR-7). TEST FIXTURES only.
 */
let h: Harness;
let kit: ReturnType<typeof verificationKit>;
let ops: string;
let pro: { token: string; userId: string; proId: string };
let caseId: string;
let slug: string;
const server = () => h.app.getHttpServer();
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const mine = async () =>
  ProfessionalClaimList.parse(
    (
      await request(server())
        .get('/api/v1/professionals/me/claims')
        .set(bearer(pro.token))
        .expect(200)
    ).body,
  ).claims;
const put = (body: object) =>
  request(server()).put('/api/v1/professionals/me/claims').set(bearer(pro.token)).send(body);
const staff = (path: string) =>
  request(server())
    .get(`/api/v1/admin/verifications/${caseId}${path}`)
    .set('Cookie', ops)
    .set('Origin', ADMIN_ORIGIN)
    .set('X-Access-Reason', encodeURIComponent('Checking claims'));
const decide = (claimId: string, body: object) =>
  request(server())
    .post(`/api/v1/admin/verifications/${caseId}/claims/${claimId}/decision`)
    .set('Cookie', ops)
    .set('Origin', ADMIN_ORIGIN)
    .set('X-Action-Reason', encodeURIComponent('Checked against the register'))
    .send(body);
const publicClaims = () => request(server()).get(`/api/v1/professionals/${slug}/claims`);

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  kit = verificationKit(h, '92350');
  ops = await staffSession(h, 'ops-claims-public@tatva.test', 'ops');
  await setting('features.mvx_pro_claims', { enabled: true });
  pro = await kit.professional('TEST Public Claims Architect', { primary: 'architects' });
  await kit.submit(pro.token, await kit.body(pro.token)).expect(201);
  const [c] = await h.db.sql<{ id: string }[]>`
    SELECT id FROM verification_cases WHERE professional_id = ${pro.proId}
     ORDER BY created_at DESC LIMIT 1`;
  caseId = c!.id;
  const [p] = await h.db.sql<
    { slug: string }[]
  >`SELECT slug FROM professionals WHERE id = ${pro.proId}`;
  slug = p!.slug;
});

afterAll(async () => {
  if (h) await setting('features.mvx_pro_claims', { enabled: false });
  await h?.close();
});

describe('HZ-03 part 2, public and staff claim reads', () => {
  it('staff read the checklist, required kinds first, and the read is audited', async () => {
    await put({ kind: 'qualification', value: 'B.Arch, TEST School', submit: true }).expect(200);
    await put({ kind: 'coa', value: 'CA/2019/12345', submit: true }).expect(200);
    await put({ kind: 'gstin', value: '27AAPFU0939F1ZV', submit: true }).expect(200);
    await put({ kind: 'experience_years', value: '12' }).expect(200);
    const list = StaffClaimList.parse((await staff('/claims').expect(200)).body);
    expect(list.required).toEqual(['coa']);
    expect(list.claims[0]!.kind).toBe('coa');
    expect(list.claims.map((c) => c.kind).sort()).toEqual(
      ['coa', 'experience_years', 'gstin', 'qualification'].sort(),
    );
    const [audit] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_log
       WHERE action = 'verification.read_claims' AND entity_id = ${caseId}`;
    expect(audit!.n).toBeGreaterThan(0);
  });

  it('the public route is 404 while the profile is not public, and while the switch is off', async () => {
    await publicClaims().expect(404);
    // An architect's trade shows publicly once the COA register check is recorded.
    await h.db.sql`UPDATE professionals
                      SET verification_status = 'verified', verified_at = now(), coa_checked_at = now(),
                          coa_checked_by_staff_id = (SELECT id FROM staff ORDER BY created_at LIMIT 1)
                    WHERE id = ${pro.proId}`;
    await setting('features.mvx_pro_claims', { enabled: false });
    await publicClaims().expect(404);
    await setting('features.mvx_pro_claims', { enabled: true });
    await publicClaims().expect(200);
  });

  it('homeowners see verified claims with the day, self-declared ones apart, never a rejected claim or a number', async () => {
    const claims = await mine();
    const id = (k: string) => claims.find((c) => c.kind === k)!;
    await decide(id('coa').id, { decision: 'verified', value_seen: 'CA/2019/12345' }).expect(200);
    await decide(id('gstin').id, {
      decision: 'rejected',
      reason_code: 'document_unreadable',
      value_seen: '27AAPFU0939F1ZV',
    }).expect(200);
    const res = await publicClaims().expect(200);
    const body = PublicClaims.parse(res.body);
    expect(body.verified).toEqual([
      {
        kind: 'coa',
        label: 'Council of Architecture registration',
        decided_on: indiaDate(new Date()),
      },
    ]);
    expect(body.self_declared.map((c) => c.label).sort()).toEqual(
      ['12 years of experience', 'B.Arch, TEST School'].sort(),
    );
    const text = JSON.stringify(res.body);
    for (const secret of ['CA/2019/12345', '27AAPFU0939F1ZV', 'gstin', 'evidence', 'staff'])
      expect(text).not.toContain(secret);
  });

  it('AC-6: no public response about the professional carries a document URL, id or key', async () => {
    const files = await h.db.sql<Record<string, unknown>[]>`
      SELECT f.* FROM files f
        JOIN verification_documents d ON f.id IN (d.file_id, d.back_file_id)
        JOIN verification_cases c ON c.id = d.case_id
       WHERE c.professional_id = ${pro.proId}`;
    expect(files.length).toBeGreaterThan(0);
    // Every identifying string of each uploaded document: its id and its storage keys.
    const secrets = files.flatMap((row) =>
      Object.values(row).filter(
        (v): v is string => typeof v === 'string' && (v === row.id || v.includes('/')),
      ),
    );
    expect(secrets.length).toBeGreaterThan(files.length);
    const open = [
      '',
      `/${slug}`,
      ...['claims', 'extras', 'page', 'badges', 'reviews'].map((p) => `/${slug}/${p}`),
    ];
    let answered = 0;
    for (const path of open) {
      const res = await request(server()).get(`/api/v1/professionals${path}`);
      expect([200, 404]).toContain(res.status);
      if (res.status === 200) answered += 1;
      const text = JSON.stringify(res.body);
      for (const secret of [...secrets, 'verification/', 'X-Amz-'])
        expect(text).not.toContain(secret);
    }
    expect(answered).toBeGreaterThanOrEqual(4);
  });

  it('AC-6: the same holds on every route open without a session, with their switches on', async () => {
    const files = await h.db.sql<{ id: string; storage_key: string; sha256: string | null }[]>`
      SELECT f.id, f.storage_key, f.sha256 FROM files f
        JOIN verification_documents d ON f.id IN (d.file_id, d.back_file_id)
        JOIN verification_cases c ON c.id = d.case_id
       WHERE c.professional_id = ${pro.proId}`;
    const secrets = files.flatMap((f) => [f.id, f.storage_key, ...(f.sha256 ? [f.sha256] : [])]);
    expect(secrets.length).toBeGreaterThan(1);
    const before = await h.db.sql<{ key: string; value: unknown }[]>`
      SELECT key, value FROM settings WHERE key LIKE 'features.%'`;
    const routes = h.app
      .get(RouteCatalogue)
      .routes()
      .filter((r) => r.method === 'GET')
      .filter((r) => r.access?.auth !== 'session' && r.access?.auth !== 'staff');
    expect(routes.length).toBeGreaterThan(40);
    const leaks: string[] = [];
    let answered = 0;
    let named = 0;
    // Once as the suite has them, once with every other switch on (the completeness gate would
    // hide this unfinished profile, so it alone stays off).
    for (const everySwitch of [false, true]) {
      if (everySwitch)
        await h.db.sql`UPDATE settings SET value = '{"enabled": true}'::jsonb
                      WHERE key LIKE 'features.%' AND value ? 'enabled' AND key <> 'features.mvx_pro_gate'`;
      for (const r of routes) {
        // A route's one address may be the professional's slug or id: ask both.
        for (const fill of [slug, pro.proId]) {
          await h.valkey.flushdb();
          // The card badges are asked for by id; the other routes ignore the extra question.
          const ask = r.path.endsWith('/badges/cards') ? `?ids=${pro.proId}` : '';
          const res = await request(server()).get(`${r.path.replace(/:\w+/g, fill)}${ask}`);
          const text = `${res.text ?? JSON.stringify(res.body)} ${res.headers.location ?? ''}`;
          if (res.status === 200) answered += 1;
          if (res.status === 200 && (text.includes(slug) || text.includes(pro.proId))) named += 1;
          for (const secret of [...secrets, 'verification/', 'X-Amz-'])
            if (text.includes(secret)) leaks.push(`${r.path} ${secret.slice(0, 20)}`);
          if (!r.path.includes(':')) break;
        }
      }
    }
    for (const row of before)
      await h.db.sql`UPDATE settings SET value = ${JSON.stringify(row.value)}::jsonb
                      WHERE key = ${row.key}`;
    expect(leaks).toEqual([]);
    // The scan reached real answers, including ones about this professional.
    expect(answered).toBeGreaterThan(20);
    expect(named).toBeGreaterThanOrEqual(4);
  }, 120_000);

  it('a COA number changed in Edit profile takes the badge down until staff check again (FR-7)', async () => {
    // An unverified profile applies the edit at once; a verified one waits for re-review, whose
    // approval runs the same reset. Here the case is still open, so the edit applies.
    await h.db
      .sql`UPDATE professionals SET verification_status = 'pending' WHERE id = ${pro.proId}`;
    await request(server())
      .patch('/api/v1/professionals/me')
      .set(bearer(pro.token))
      .send({ coa_registration_no: 'CA/2020/54321' })
      .expect(200);
    const coa = (await mine()).find((c) => c.kind === 'coa')!;
    expect(coa).toMatchObject({ value: 'CA/2020/54321', state: 'submitted', decided_on: null });
    // A new number clears the old register check too, so the trade is hidden until staff record a
    // new one; even then the claim waits for its own staff decision.
    await publicClaims().expect(404);
    await h.db.sql`UPDATE professionals
                      SET verification_status = 'verified', coa_checked_at = now(),
                          coa_checked_by_staff_id = (SELECT id FROM staff ORDER BY created_at LIMIT 1)
                    WHERE id = ${pro.proId}`;
    const body = PublicClaims.parse((await publicClaims().expect(200)).body);
    expect(body.verified).toEqual([]);
    expect(body.self_declared.map((c) => c.kind)).toContain('coa');
  });

  it('a GST number changed in Edit profile loses its verified claim at once too (FR-7)', async () => {
    const before = (await mine()).find((c) => c.kind === 'gstin')!;
    await h.db.sql`UPDATE professional_claims
                      SET state = 'verified', decided_at = now(), reason_code = NULL,
                          decided_by_staff_id = (SELECT id FROM staff ORDER BY created_at LIMIT 1)
                    WHERE id = ${before.id}`;
    await h.db
      .sql`UPDATE professionals SET verification_status = 'pending' WHERE id = ${pro.proId}`;
    await request(server())
      .patch('/api/v1/professionals/me')
      .set(bearer(pro.token))
      .send({ gstin: '06ABCDE1234F1Z5' })
      .expect(200);
    const after = (await mine()).filter((c) => c.kind === 'gstin');
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({
      id: before.id,
      value: '06ABCDE1234F1Z5',
      state: 'submitted',
      decided_on: null,
    });
    const [row] = await h.db.sql<{ staff: string | null; at: string | null }[]>`
      SELECT decided_by_staff_id AS staff, decided_at AS at
        FROM professional_claims WHERE id = ${before.id}`;
    expect(row).toEqual({ staff: null, at: null });
  });
});
