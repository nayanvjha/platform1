import {
  ErrorEnvelope,
  PORTFOLIO_CONSENT_WORDING_VERSION,
  PortfolioConsentDetail,
  PortfolioConsentList,
  PortfolioConsentOwn,
  PortfolioConsentOwnList,
  PortfolioConsentWaitingList,
  type PortfolioProjectDetail,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * P2.6 design parity (screens 092 and 093): portfolio consent. A professional asks the homeowner of
 * one of their jobs whether a portfolio project may be shown; the homeowner reads the photos and the
 * agreement, then agrees, declines or withdraws. The properties under test: only that homeowner reads
 * the request; withdrawing or declining hides the project and blocks publishing; an edit after the
 * ask makes the request stale; a decision on old wording is refused; every act leaves an append-only
 * proof row; and with `features.portfolio_consent` off (seed 143) asking and agreeing answer 404
 * while reading, taking back, declining and withdrawing stay open.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let ho: { token: string; userId: string };
let stranger: { token: string; userId: string };
let pro: { token: string; userId: string; proId: string };
let otherPro: { token: string; userId: string; proId: string };
let jobId: string;
let strangerJobId: string;
const server = () => h.app.getHttpServer();
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const ruleOf = (body: unknown) =>
  (ErrorEnvelope.parse(body).error.details as { rule?: string } | undefined)?.rule;
const setFlag = (enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb
            WHERE key = 'features.portfolio_consent'`;
const PRO_BASE = '/api/v1/professionals/me/portfolio-projects';

const ask = (token: string, portfolioId: string, projectId: string) =>
  request(server())
    .post(`${PRO_BASE}/${portfolioId}/consent-requests`)
    .set(bearer(token))
    .send({ project_id: projectId });
const read = (token: string, id: string) =>
  request(server()).get(`/api/v1/me/portfolio-consents/${id}`).set(bearer(token));
const decide = (
  token: string,
  id: string,
  decision: 'grant' | 'decline' | 'withdraw',
  wording = PORTFOLIO_CONSENT_WORDING_VERSION,
) =>
  request(server())
    .post(`/api/v1/me/portfolio-consents/${id}/decision`)
    .set(bearer(token))
    .send({ decision, wording_version: wording });

/** A job between the professional and a homeowner, already agreed (status active). */
async function job(
  homeowner: { token: string; userId: string },
  professional: { proId: string; userId: string },
) {
  const conversation = await k.enquire(homeowner.token, professional.proId);
  const [row] = await h.db.sql<{ id: string }[]>`
    INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                          accepted_estimate_version, accepted_at, created_by_user_id)
    VALUES (${conversation.conversation.id}, ${homeowner.userId}, ${professional.proId}, 'Kitchen', 'active',
            1, now(), ${professional.userId})
    RETURNING id`;
  return row!.id;
}

/** A draft portfolio project with two approved photos and rights confirmed. */
async function draftPortfolio(title = 'Warm neutral 3BHK in Gurugram') {
  const p = await k.kit.project(pro.token, { title, rights_confirmed: true, room_type: 'living' });
  await k.kit.photo(pro.token, p.id);
  await k.kit.photo(pro.token, p.id);
  return k.kit.detail(pro.token, p.id);
}

async function proofActions(consentId: string): Promise<string[]> {
  const rows = await h.db.sql<{ action: string }[]>`
    SELECT action FROM portfolio_consent_events WHERE consent_id = ${consentId} ORDER BY created_at, id`;
  return rows.map((r) => r.action);
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  k = conversationKit(h, '9426');
  ho = await k.homeowner('Ananya Rao', 'homeowner');
  stranger = await k.homeowner('Kabir Das', 'homeowner');
  pro = await k.verifiedPro('Meera Nair');
  otherPro = await k.verifiedPro('Other Studio');
  await h.valkey.flushdb();
  jobId = await job(ho, pro);
  strangerJobId = await job(stranger, otherPro);
});

beforeEach(async () => {
  await setFlag(true);
});

afterAll(async () => {
  await setFlag(false);
  await h?.close();
});

describe('switch off (seed 143)', () => {
  it('refuses to ask and stores nothing', async () => {
    const p = await draftPortfolio('Switch off room');
    await setFlag(false);
    const before = await h.db.sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM portfolio_consents`;
    expect(codeOf((await ask(pro.token, p.id, jobId).expect(404)).body)).toBe('NOT_FOUND');
    const after = await h.db.sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM portfolio_consents`;
    expect(after[0]!.n).toBe(before[0]!.n);
  });

  it('never strands an agreement or a request when turned off', async () => {
    const p = await draftPortfolio('Turned off later');
    const asked = PortfolioConsentOwn.parse((await ask(pro.token, p.id, jobId).expect(201)).body);
    await decide(ho.token, asked.id, 'grant').expect(200);
    await k.kit.patch(pro.token, p.id, { status: 'published' }).expect(200);
    const q = await draftPortfolio('Asked, then turned off');
    const waiting = PortfolioConsentOwn.parse((await ask(pro.token, q.id, jobId).expect(201)).body);

    await setFlag(false);
    // The homeowner still reads and withdraws, which still hides the project.
    const seen = PortfolioConsentDetail.parse((await read(ho.token, asked.id).expect(200)).body);
    expect(seen.can).toEqual({ grant: false, decline: false, withdraw: true });
    await decide(ho.token, asked.id, 'withdraw').expect(200);
    expect((await k.kit.detail(pro.token, p.id)).status).toBe('hidden');
    // Agreeing is a way in, so it waits for the switch; the professional can take the ask back.
    await decide(ho.token, waiting.id, 'grant').expect(404);
    await request(server())
      .post(`${PRO_BASE}/${q.id}/consent-requests/${waiting.id}/cancel`)
      .set(bearer(pro.token))
      .expect(200);
    await k.kit.patch(pro.token, q.id, { status: 'published' }).expect(200);
  });
});

describe('ask, read, agree, withdraw', () => {
  it('runs the whole flow and hides the project on withdrawal', async () => {
    const p = await draftPortfolio();
    const asked = PortfolioConsentOwn.parse((await ask(pro.token, p.id, jobId).expect(201)).body);
    expect(asked).toMatchObject({ status: 'pending', project_id: jobId, content_current: true });

    // The homeowner gets an in-app notice that opens the request.
    const [notice] = await h.db.sql<{ event_code: string; deep_link: string }[]>`
      SELECT event_code, deep_link FROM notifications WHERE user_id = ${ho.userId}
       AND entity_type = 'portfolio_consent' AND entity_id = ${asked.id}`;
    expect(notice).toEqual({
      event_code: 'NTF-68',
      deep_link: `/account/portfolio-requests/${asked.id}`,
    });

    const list = PortfolioConsentList.parse(
      (
        await request(server())
          .get('/api/v1/me/portfolio-consents')
          .set(bearer(ho.token))
          .expect(200)
      ).body,
    );
    expect(list.data[0]).toMatchObject({
      id: asked.id,
      status: 'pending',
      professional_name: 'Meera Nair',
      title: 'Warm neutral 3BHK in Gurugram',
    });

    const detail = PortfolioConsentDetail.parse((await read(ho.token, asked.id).expect(200)).body);
    expect(detail.content).toMatchObject({ title: p.title, room_type: 'living', ai_edited: false });
    expect(detail.content!.images).toHaveLength(2);
    expect(detail.content!.images.every((i) => i.display_url !== null)).toBe(true);
    expect(detail.agreement).toEqual({
      version: PORTFOLIO_CONSENT_WORDING_VERSION,
      text: expect.stringContaining('I agree that Meera Nair may show these photos and words'),
    });
    expect(detail.can).toEqual({ grant: true, decline: true, withdraw: false });

    const granted = PortfolioConsentDetail.parse(
      (await decide(ho.token, asked.id, 'grant').expect(200)).body,
    );
    expect(granted).toMatchObject({ status: 'granted', can: { withdraw: true, grant: false } });

    // Agreed: the professional may publish.
    await k.kit.patch(pro.token, p.id, { status: 'published' }).expect(200);

    const withdrawn = PortfolioConsentDetail.parse(
      (await decide(ho.token, asked.id, 'withdraw').expect(200)).body,
    );
    expect(withdrawn.status).toBe('revoked');
    expect((await k.kit.detail(pro.token, p.id)).status).toBe('hidden');

    // Withdrawn: publishing is refused, whatever the switch.
    const again = await k.kit.patch(pro.token, p.id, { status: 'published' }).expect(409);
    expect(ruleOf(again.body)).toBe('portfolio_consent_revoked');
    await setFlag(false);
    const off = await k.kit.patch(pro.token, p.id, { status: 'published' }).expect(409);
    expect(ruleOf(off.body)).toBe('portfolio_consent_revoked');

    expect(await proofActions(asked.id)).toEqual(['requested', 'given', 'withdrawn']);
  });

  it('closes the public project read within 60 s of a withdrawal (HZ-04 AC-3)', async () => {
    const p = await draftPortfolio('Withdrawn from view');
    const asked = PortfolioConsentOwn.parse((await ask(pro.token, p.id, jobId).expect(201)).body);
    await decide(ho.token, asked.id, 'grant').expect(200);
    await k.kit.patch(pro.token, p.id, { status: 'published' }).expect(200);
    // Read it first: a wrong path would give the 404 below on its own.
    const publicRead = () => request(server()).get(`/api/v1/portfolio-projects/${p.id}`);
    await publicRead().expect(200);

    const from = Date.now();
    await decide(ho.token, asked.id, 'withdraw').expect(200);
    await publicRead().expect(404);
    expect(Date.now() - from).toBeLessThan(60_000);
  });

  it('a decline hides the project and blocks publishing; the professional sees it', async () => {
    const p = await draftPortfolio('Decline room');
    const asked = PortfolioConsentOwn.parse((await ask(pro.token, p.id, jobId).expect(201)).body);
    // Unanswered: publishing waits.
    const waiting = await k.kit.patch(pro.token, p.id, { status: 'published' }).expect(409);
    expect(ruleOf(waiting.body)).toBe('portfolio_consent_pending');
    await decide(ho.token, asked.id, 'decline').expect(200);
    const own = PortfolioConsentOwnList.parse(
      (
        await request(server())
          .get(`${PRO_BASE}/${p.id}/consent-requests`)
          .set(bearer(pro.token))
          .expect(200)
      ).body,
    );
    expect(own.data[0]).toMatchObject({ id: asked.id, status: 'declined' });
    const blocked = await k.kit.patch(pro.token, p.id, { status: 'published' }).expect(409);
    expect(ruleOf(blocked.body)).toBe('portfolio_consent_declined');
    expect(await proofActions(asked.id)).toEqual(['requested', 'declined']);
  });
});

describe('provenance read (P2.16, screen 094)', () => {
  it('the own list carries what the badge needs, and an edit makes the agreement stale', async () => {
    const p = await draftPortfolio('Provenance room');
    const asked = PortfolioConsentOwn.parse((await ask(pro.token, p.id, jobId).expect(201)).body);
    await decide(ho.token, asked.id, 'grant').expect(200);
    const ownList = async () =>
      PortfolioConsentOwnList.parse(
        (
          await request(server())
            .get(`${PRO_BASE}/${p.id}/consent-requests`)
            .set(bearer(pro.token))
            .expect(200)
        ).body,
      ).data;
    const [agreed] = await ownList();
    expect(agreed).toMatchObject({
      id: asked.id,
      status: 'granted',
      project_id: jobId,
      project_title: 'Kitchen',
      content_current: true,
    });
    expect(agreed!.granted_at).not.toBeNull();

    await k.kit.patch(pro.token, p.id, { description: 'Words added after agreeing.' }).expect(200);
    const [stale] = await ownList();
    expect(stale).toMatchObject({ id: asked.id, status: 'granted', content_current: false });
  });
});

describe('waiting for the client (HZ-04 section 6)', () => {
  const waiting = async (token: string) =>
    PortfolioConsentWaitingList.parse(
      (
        await request(server())
          .get('/api/v1/professionals/me/portfolio-consents')
          .set(bearer(token))
          .expect(200)
      ).body,
    ).data.map((w) => w.portfolio_project_id);

  it('names a project from the ask to the answer, to its professional only', async () => {
    const p = await draftPortfolio('Waiting for an answer');
    expect(await waiting(pro.token)).not.toContain(p.id);
    const asked = PortfolioConsentOwn.parse((await ask(pro.token, p.id, jobId).expect(201)).body);
    expect(await waiting(pro.token)).toContain(p.id);
    expect(await waiting(otherPro.token)).toEqual([]);
    await request(server())
      .get('/api/v1/professionals/me/portfolio-consents')
      .set(bearer(ho.token))
      .expect(403);
    await decide(ho.token, asked.id, 'grant').expect(200);
    expect(await waiting(pro.token)).not.toContain(p.id);
  });

  it('stops waiting once the words asked about have changed', async () => {
    const p = await draftPortfolio('Edited while waiting');
    await ask(pro.token, p.id, jobId).expect(201);
    expect(await waiting(pro.token)).toContain(p.id);
    await k.kit.patch(pro.token, p.id, { description: 'Different words.' }).expect(200);
    expect(await waiting(pro.token)).not.toContain(p.id);
  });
});

describe('what was asked is what is agreed', () => {
  it('refuses to agree after the professional edits the words, and on old wording', async () => {
    const p = await draftPortfolio('Edited room');
    const asked = PortfolioConsentOwn.parse((await ask(pro.token, p.id, jobId).expect(201)).body);
    const stale = await decide(ho.token, asked.id, 'grant', 'an-older-version').expect(409);
    expect(ruleOf(stale.body)).toBe('wording_changed');

    await k.kit
      .patch(pro.token, p.id, { description: 'New words the homeowner never read.' })
      .expect(200);
    const detail = PortfolioConsentDetail.parse((await read(ho.token, asked.id).expect(200)).body);
    expect(detail.content).toBeNull();
    expect(detail.can.grant).toBe(false);
    const changed = await decide(ho.token, asked.id, 'grant').expect(409);
    expect(ruleOf(changed.body)).toBe('content_changed');
    // The professional sees the request is stale and can take it back.
    const cancelled = PortfolioConsentOwn.parse(
      (
        await request(server())
          .post(`${PRO_BASE}/${p.id}/consent-requests/${asked.id}/cancel`)
          .set(bearer(pro.token))
          .expect(200)
      ).body,
    );
    expect(cancelled).toMatchObject({ status: 'cancelled', content_current: false });
  });

  it('a project edited after agreement cannot be published until asked again', async () => {
    const p = await draftPortfolio('Agreed then edited');
    const asked = PortfolioConsentOwn.parse((await ask(pro.token, p.id, jobId).expect(201)).body);
    await decide(ho.token, asked.id, 'grant').expect(200);
    await k.kit.photo(pro.token, p.id);
    const res = await k.kit.patch(pro.token, p.id, { status: 'published' }).expect(409);
    expect(ruleOf(res.body)).toBe('portfolio_consent_changed');
  });
});

describe('a published project keeps showing what was agreed', () => {
  it('refuses edits that change it, and a fresh ask replaces a stale agreement', async () => {
    const p = await draftPortfolio('Agreed and published');
    const asked = PortfolioConsentOwn.parse((await ask(pro.token, p.id, jobId).expect(201)).body);
    await decide(ho.token, asked.id, 'grant').expect(200);
    await k.kit.patch(pro.token, p.id, { status: 'published' }).expect(200);

    const words = await k.kit
      .patch(pro.token, p.id, { description: 'Never agreed to.' })
      .expect(409);
    expect(ruleOf(words.body)).toBe('portfolio_consent_changed');
    const file = await k.kit.files.portfolioFile(pro.token, 'approved');
    const photo = await k.kit.attachRaw(pro.token, p.id, { file_id: file }).expect(409);
    expect(ruleOf(photo.body)).toBe('portfolio_consent_changed');
    const unchanged = await k.kit.detail(pro.token, p.id);
    expect(unchanged).toMatchObject({ status: 'published', description: p.description });
    expect(unchanged.images).toHaveLength(2);

    // Back to draft, edit, ask again: the stale agreement is kept, cancelled as superseded.
    await k.kit.patch(pro.token, p.id, { status: 'draft' }).expect(200);
    await k.kit.patch(pro.token, p.id, { description: 'New words to agree to.' }).expect(200);
    const again = PortfolioConsentOwn.parse((await ask(pro.token, p.id, jobId).expect(201)).body);
    expect(again.status).toBe('pending');
    const [old] = await h.db.sql<{ status: string; cancel_reason: string | null }[]>`
      SELECT status, cancel_reason FROM portfolio_consents WHERE id = ${asked.id}`;
    expect(old).toEqual({ status: 'cancelled', cancel_reason: 'superseded' });
    expect(await proofActions(asked.id)).toEqual(['requested', 'given', 'cancelled']);
    await decide(ho.token, again.id, 'grant').expect(200);
    await k.kit.patch(pro.token, p.id, { status: 'published' }).expect(200);
  });
});

describe('an answer while the professional acts on the same project', () => {
  /** Resolves once a transaction of this test database waits for a row lock. */
  async function someoneWaits() {
    for (let i = 0; i < 200; i += 1) {
      const [w] = await h.db.sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`;
      if (w!.n > 0) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('nothing waited for a lock');
  }

  // Asking again and taking a request back hold the project, then reach for the consent. An answer
  // takes them in the same order, so it waits its turn and both finish.
  it.each(['withdraw', 'decline'] as const)('%s waits its turn and is kept', async (decision) => {
    const p = await draftPortfolio(`Same moment ${decision}`);
    const asked = PortfolioConsentOwn.parse((await ask(pro.token, p.id, jobId).expect(201)).body);
    if (decision === 'withdraw') {
      await decide(ho.token, asked.id, 'grant').expect(200);
      await k.kit.patch(pro.token, p.id, { status: 'published' }).expect(200);
    }
    let answer!: Promise<{ status: number }>;
    await h.db.sql.begin(async (tx) => {
      await tx`SELECT 1 FROM portfolio_projects WHERE id = ${p.id} FOR UPDATE`;
      answer = decide(ho.token, asked.id, decision).then((r) => ({ status: r.status }));
      await someoneWaits();
      await tx`SELECT 1 FROM portfolio_consents WHERE id = ${asked.id} FOR UPDATE`;
    });
    expect(await answer).toEqual({ status: 200 });
    const [row] = await h.db.sql<{ status: string }[]>`
      SELECT status FROM portfolio_consents WHERE id = ${asked.id}`;
    expect(row!.status).toBe(decision === 'withdraw' ? 'revoked' : 'declined');
    expect((await k.kit.detail(pro.token, p.id)).status).toBe(
      decision === 'withdraw' ? 'hidden' : 'draft',
    );
  });

  it('an answer that waited reads the request again: one taken back meanwhile is refused', async () => {
    const p = await draftPortfolio('Taken back meanwhile');
    const asked = PortfolioConsentOwn.parse((await ask(pro.token, p.id, jobId).expect(201)).body);
    let answer!: Promise<{ status: number; body: unknown }>;
    await h.db.sql.begin(async (tx) => {
      await tx`SELECT 1 FROM portfolio_projects WHERE id = ${p.id} FOR UPDATE`;
      answer = decide(ho.token, asked.id, 'grant').then((r) => ({
        status: r.status,
        body: r.body as unknown,
      }));
      await someoneWaits();
      await tx`UPDATE portfolio_consents SET status = 'cancelled', cancelled_at = now(),
                      cancel_reason = 'professional' WHERE id = ${asked.id}`;
    });
    const refused = await answer;
    expect(refused.status).toBe(409);
    expect(ruleOf(refused.body)).toBe('not_pending');
  });
});

describe('who may ask and who may read', () => {
  it('asks only for the professional own job, once at a time, with every photo ready', async () => {
    const p = await draftPortfolio('Rules room');
    // Another professional's job: the same 404 as a missing project.
    expect(codeOf((await ask(pro.token, p.id, strangerJobId).expect(404)).body)).toBe('NOT_FOUND');
    const first = PortfolioConsentOwn.parse((await ask(pro.token, p.id, jobId).expect(201)).body);
    expect(ruleOf((await ask(pro.token, p.id, jobId).expect(409)).body)).toBe('already_asked');
    // Another professional cannot read or cancel it.
    await request(server())
      .get(`${PRO_BASE}/${p.id}/consent-requests`)
      .set(bearer(otherPro.token))
      .expect(404);
    // A photo still waiting for checks: the homeowner would not see it, so asking waits.
    const waiting = await k.kit.project(pro.token, {
      title: 'Waiting photo',
      rights_confirmed: true,
    });
    await k.kit.photo(pro.token, waiting.id, 'pending');
    expect(ruleOf((await ask(pro.token, waiting.id, jobId).expect(409)).body)).toBe(
      'images_not_ready',
    );
    // Only the homeowner of the job reads the request.
    await read(stranger.token, first.id).expect(404);
    await read(pro.token, first.id).expect(404);
    await decide(stranger.token, first.id, 'grant').expect(404);
  });

  it('does not ask a homeowner who blocked the professional', async () => {
    const p: PortfolioProjectDetail = await draftPortfolio('Blocked room');
    await h.db
      .sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${ho.userId}, ${pro.userId})`;
    try {
      expect(ruleOf((await ask(pro.token, p.id, jobId).expect(409)).body)).toBe(
        'homeowner_unavailable',
      );
    } finally {
      await h.db
        .sql`DELETE FROM blocks WHERE blocker_user_id = ${ho.userId} AND blocked_user_id = ${pro.userId}`;
    }
  });
});
