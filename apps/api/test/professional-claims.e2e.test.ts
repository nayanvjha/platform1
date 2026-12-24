import { ProfessionalClaim, ProfessionalClaimList } from '@tatva/contracts';
import { type DbHandle, schema } from '@tatva/db';
import { connectAs } from '@tatva/db/testing';
import { drizzle } from 'drizzle-orm/postgres-js';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { indiaDate, publicClaimsOf } from '../src/modules/professionals/claims-store';
import { ProfessionalClaimsService } from '../src/modules/professionals/professional-claims.service';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';
import { verificationKit } from './verification';

/**
 * HZ-03 verification v2: claims with evidence states. A professional declares or submits; only a
 * staff decision verifies (FR-2), and the database refuses a verified row without staff or a
 * worker write. A changed verified value goes back to submitted (FR-7). TEST FIXTURES only.
 * The member route runs here with the grants it has in production (`tatva_app`): the harness connects
 * as the owner, which hid that the API could not save any claim (0402).
 */
let h: Harness;
let kit: ReturnType<typeof verificationKit>;
let ops: string;
let pro: { token: string; userId: string; proId: string };
let caseId: string;
let appSql: ReturnType<typeof connectAs>;
const server = () => h.app.getHttpServer();
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const mine = () => request(server()).get('/api/v1/professionals/me/claims').set(bearer(pro.token));
const put = (body: object) =>
  request(server()).put('/api/v1/professionals/me/claims').set(bearer(pro.token)).send(body);
const decide = (claimId: string, body: object) =>
  request(server())
    .post(`/api/v1/admin/verifications/${caseId}/claims/${claimId}/decision`)
    .set('Cookie', ops)
    .set('Origin', ADMIN_ORIGIN)
    .set('X-Action-Reason', encodeURIComponent('Checked against the COA register'))
    .send(body);
const claim = async (kind: string) =>
  ProfessionalClaimList.parse((await mine().expect(200)).body).claims.find((c) => c.kind === kind)!;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 8 });
  kit = verificationKit(h, '92320');
  appSql = connectAs(h.db.url, 'tatva_app');
  const asApp: DbHandle = {
    sql: appSql,
    db: drizzle(appSql, { schema }),
    close: () => appSql.end(),
  };
  Object.assign(h.app.get(ProfessionalClaimsService), { db: asApp });
  ops = await staffSession(h, 'ops-claims@tatva.test', 'ops');
  await setting('features.mvx_pro_claims', { enabled: true });
  const a = await kit.professional('TEST Claims Architect', { primary: 'architects' });
  pro = a;
  await kit.submit(pro.token, await kit.body(pro.token)).expect(201);
  const [c] = await h.db.sql<{ id: string }[]>`
    SELECT id FROM verification_cases WHERE professional_id = ${pro.proId}
     ORDER BY created_at DESC LIMIT 1`;
  caseId = c!.id;
});

afterAll(async () => {
  if (h) await setting('features.mvx_pro_claims', { enabled: false });
  await appSql?.end();
  await h?.close();
});

describe('HZ-03 professional claims', () => {
  it('is 404 while the switch is off, for the member and for staff', async () => {
    await setting('features.mvx_pro_claims', { enabled: false });
    await mine().expect(404);
    await decide('00000000-0000-4000-8000-000000000001', {
      decision: 'verified',
      value_seen: 'CA/2019/12345',
    }).expect(404);
    await setting('features.mvx_pro_claims', { enabled: true });
  });

  it('an architect is asked for a COA number; a bad format is refused (400)', async () => {
    const list = ProfessionalClaimList.parse((await mine().expect(200)).body);
    expect(list.required).toEqual(['coa']);
    const bad = await put({ kind: 'coa', value: 'COA-12345', submit: true }).expect(400);
    expect(JSON.stringify(bad.body)).toContain('coa_format');
  });

  it('the member route never verifies: submit gives submitted', async () => {
    await put({ kind: 'coa', value: 'CA/2019/12345', submit: true }).expect(200);
    expect((await claim('coa')).state).toBe('submitted');
    await put({ kind: 'gstin', value: '27AAPFU0939F1ZV' }).expect(200);
    expect((await claim('gstin')).state).toBe('self_declared');
  });

  it('staff verify with who and when; a stale value is refused (409); reject needs a reason', async () => {
    const coa = await claim('coa');
    expect(
      (await decide(coa.id, { decision: 'verified', value_seen: 'CA/2019/99999' })).status,
    ).toBe(409);
    const done = ProfessionalClaim.parse(
      (await decide(coa.id, { decision: 'verified', value_seen: coa.value }).expect(200)).body,
    );
    expect(done.state).toBe('verified');
    expect(done.decided_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const [row] = await h.db.sql<{ staff: string | null }[]>`
      SELECT decided_by_staff_id AS staff FROM professional_claims WHERE id = ${coa.id}`;
    expect(row!.staff).not.toBeNull();
    const gst = await claim('gstin');
    await decide(gst.id, { decision: 'rejected', value_seen: gst.value }).expect(400);
    const rejected = ProfessionalClaim.parse(
      (
        await decide(gst.id, {
          decision: 'rejected',
          reason_code: 'gstin_not_active',
          value_seen: gst.value,
        }).expect(200)
      ).body,
    );
    expect(rejected).toMatchObject({ state: 'rejected', reason_code: 'gstin_not_active' });
    const [events] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM verification_events
       WHERE case_id = ${caseId} AND reason_code LIKE 'claim\\_%'`;
    expect(events!.n).toBe(2);
    const [audits] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_log
       WHERE action = 'professional.claim_decision' AND actor_type = 'staff'
         AND entity_id IN (${coa.id}, ${gst.id})`;
    expect(audits!.n).toBe(2);
    const [kept] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_log
       WHERE entity_id IN (${coa.id}, ${gst.id})
         AND concat(before::text, after::text) LIKE '%value%'`;
    expect(kept!.n).toBe(0);
  });

  it('tells the professional once per decision, without the claim or the reason (NTF-64)', async () => {
    const notices = () => h.db.sql<{ title: string; body: string | null; link: string }[]>`
      SELECT title, body, deep_link AS link FROM notifications
       WHERE user_id = ${pro.userId} AND event_code = 'NTF-64' ORDER BY created_at`;
    const before = await notices();
    expect(before.map((n) => n.title)).toEqual([
      'We checked a claim on your profile and verified it.',
      'We could not verify a claim on your profile. Open your claims to see why.',
    ]);
    expect(before.every((n) => n.link === '/pro/claims' && n.body === null)).toBe(true);
    // The same outcome again, with the reason corrected, is not a new notice.
    const gst = await claim('gstin');
    await decide(gst.id, {
      decision: 'rejected',
      reason_code: 'gstin_not_active',
      value_seen: gst.value,
    }).expect(200);
    expect(await notices()).toHaveLength(2);
  });

  it('a changed verified value goes back to submitted (FR-7); resubmitting a rejected one too', async () => {
    await put({ kind: 'coa', value: 'CA/2020/54321' }).expect(200);
    const changed = await claim('coa');
    expect(changed).toMatchObject({ state: 'submitted', value: 'CA/2020/54321', decided_on: null });
    const [old] = await h.db.sql<{ staff: string | null; at: string | null }[]>`
      SELECT decided_by_staff_id AS staff, decided_at AS at
        FROM professional_claims WHERE id = ${changed.id}`;
    expect(old).toEqual({ staff: null, at: null });
    await put({ kind: 'gstin', value: '27AAPFU0939F1ZV', submit: true }).expect(200);
    expect((await claim('gstin')).state).toBe('submitted');
  });

  it('a rejected claim goes back three times in 30 days, then waits (429)', async () => {
    const reject = async () => {
      const c = await claim('gstin');
      await decide(c.id, {
        decision: 'rejected',
        reason_code: 'gstin_not_active',
        value_seen: c.value,
      }).expect(200);
    };
    const again = () => put({ kind: 'gstin', value: '27AAPFU0939F1ZV', submit: true });
    // The test above already sent it back once.
    for (let i = 0; i < 2; i++) {
      await reject();
      await again().expect(200);
    }
    await reject();
    await again().expect(429);
    expect((await claim('gstin')).state).toBe('rejected');
    await h.db.sql`UPDATE professional_claims SET resubmit_since = now() - interval '31 days'
                    WHERE professional_id = ${pro.proId} AND kind = 'gstin'`;
    await again().expect(200);
  });

  it('a refused qualification sent again keeps its row, loses the old decision and stays private', async () => {
    const shown = async () =>
      (await publicClaimsOf(h.db.db, pro.proId)).self_declared.map((c) => c.label).join(' | ');
    const row = async (id: string) =>
      (
        await h.db
          .sql`SELECT state, value, decided_by_staff_id AS staff, decided_at AS at, reason_code AS reason
                         FROM professional_claims WHERE id = ${id}`
      )[0];
    const q = { kind: 'qualification', submit: true };
    const refuse = (id: string, value_seen: string) =>
      decide(id, { decision: 'rejected', reason_code: 'evidence_missing', value_seen }).expect(200);
    await put({ ...q, value: 'TEST Diploma one' }).expect(200);
    const { id } = await claim('qualification');
    expect(await shown()).toContain('TEST Diploma one');

    // The same words, from an app that does not name the claim.
    await refuse(id, 'TEST Diploma one');
    await put({ ...q, value: 'TEST Diploma one' }).expect(200);
    expect(await row(id)).toEqual({
      state: 'submitted',
      value: 'TEST Diploma one',
      staff: null,
      at: null,
      reason: null,
    });
    expect(await shown()).not.toContain('TEST Diploma one');

    // Saved without sending it for a check: still not public, and no old decision on it.
    await refuse(id, 'TEST Diploma one');
    await put({ kind: 'qualification', value: 'TEST Diploma one' }).expect(200);
    expect(await row(id)).toMatchObject({ state: 'self_declared', staff: null, reason: null });
    expect(await shown()).not.toContain('TEST Diploma one');
    await put({ ...q, value: 'TEST Diploma one' }).expect(200);

    // Changed words change the refused claim instead of leaving it behind a new one.
    await refuse(id, 'TEST Diploma one');
    await put({ ...q, id, value: 'TEST Diploma two' }).expect(200);
    expect(await row(id)).toMatchObject({
      state: 'submitted',
      value: 'TEST Diploma two',
      staff: null,
    });
    const mineNow = ProfessionalClaimList.parse((await mine().expect(200)).body).claims;
    expect(mineNow.filter((c) => c.value.startsWith('TEST Diploma')).length).toBe(1);
    expect(await shown()).not.toContain('TEST Diploma');

    // Words another claim already has, and a claim that is not this professional's.
    await put({ kind: 'qualification', value: 'TEST Diploma three' }).expect(200);
    await put({ ...q, id, value: 'TEST Diploma three' }).expect(400);
    await put({ ...q, id: pro.proId, value: 'TEST Diploma four' }).expect(404);
    expect(indiaDate(new Date('2026-12-23T19:27:00Z'))).toBe('2026-12-24');
  });

  it('the required list is the setting, for the member and the staff checklist alike', async () => {
    await setting('verification.mandatory_claims', {
      registration_trades: ['coa'],
      all_trades: ['gstin'],
    });
    try {
      const list = ProfessionalClaimList.parse((await mine().expect(200)).body);
      expect(list.required).toEqual(['coa', 'gstin']);
      const staff = await request(server())
        .get(`/api/v1/admin/verifications/${caseId}/claims`)
        .set('Cookie', ops)
        .set('Origin', ADMIN_ORIGIN)
        .set('X-Access-Reason', encodeURIComponent('Verification review'))
        .expect(200);
      expect((staff.body as { required: string[] }).required).toEqual(['coa', 'gstin']);
    } finally {
      await h.db.sql`DELETE FROM settings WHERE key = 'verification.mandatory_claims'`;
    }
  });

  it('the database refuses a verified row without staff, and any write by the worker role', async () => {
    const coa = await claim('coa');
    await expect(
      h.db.sql`UPDATE professional_claims SET state = 'verified' WHERE id = ${coa.id}`,
    ).rejects.toThrow(/professional_claims_verified_by_staff_ck/);
    await expect(
      appSql`UPDATE professional_claims SET decided_at = now() WHERE id = ${coa.id}`,
    ).rejects.toThrow(/permission denied/);
    const worker = connectAs(h.db.url, 'tatva_worker');
    try {
      await expect(
        worker`UPDATE professional_claims SET note = 'x' WHERE id = ${coa.id}`,
      ).rejects.toThrow(/permission denied/);
    } finally {
      await worker.end();
    }
  });

  it('a changed value loses its check for all five kinds, and all 12 decisions keep who and why (AC-2, AC-4)', async () => {
    const since = (await h.db.sql<{ at: string }[]>`SELECT now()::text AS at`)[0]!.at;
    const kinds: [string, string, string][] = [
      ['coa', 'CA/2021/11111', 'CA/2021/22222'],
      ['gstin', '29AAPFU0939F1ZR', '27AAPFU0939F1ZV'],
      ['qualification', 'TEST Degree one', 'TEST Degree two'],
      ['experience_years', '7', '8'],
      ['award', 'TEST Award one', 'TEST Award two'],
    ];
    const byValue = async (kind: string, value: string) =>
      ProfessionalClaimList.parse((await mine().expect(200)).body).claims.find(
        (c) => c.kind === kind && c.value === value,
      )!;
    let decisions = 0;
    const settle = async (id: string, body: object) => {
      await decide(id, body).expect(200);
      decisions += 1;
    };
    for (const [i, [kind, first, second]] of kinds.entries()) {
      await put({ kind, value: first, submit: true }).expect(200);
      const { id } = await byValue(kind, first);
      await settle(id, { decision: 'verified', value_seen: first });
      await put({ kind, id, value: second, submit: true }).expect(200);
      const changed = await byValue(kind, second);
      expect(changed).toMatchObject({ id, state: 'submitted', decided_on: null });
      const reason_code = 'evidence_missing';
      await settle(id, { decision: 'rejected', reason_code, value_seen: second });
      if (i < 2) await settle(id, { decision: 'verified', value_seen: second });
    }
    expect(decisions).toBe(12);
    const events = await h.db.sql<{ reason_code: string | null; staff: string | null }[]>`
      SELECT reason_code, staff_id::text AS staff FROM verification_events
       WHERE case_id = ${caseId} AND reason_code LIKE 'claim\\_%' AND created_at >= ${since}`;
    expect(events).toHaveLength(12);
    expect(events.every((e) => e.staff && e.reason_code)).toBe(true);
  });
});
