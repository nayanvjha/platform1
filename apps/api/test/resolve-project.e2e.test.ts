import { randomUUID } from 'node:crypto';
import { HomeProjectDetail, ResolvedProject } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit, errorOf } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * UX-07: `GET /resolve/project/:id` on the real AppModule. Every kind for the people who may open
 * it, and one identical 404 for everyone and everything else. Every name is a test fixture.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let owner: Member;
let viewer: Member;
let stranger: Member;
let pro: Member & { proId: string };
let projectId: string;
let jobId: string;
let workId: string;

const API = '/api/v1';
const get = (who: Member, id: string) =>
  request(h.app.getHttpServer()).get(`${API}/resolve/project/${id}`).set(bearer(who.token));
const resolve = async (who: Member, id: string) =>
  ResolvedProject.parse((await get(who, id).expect(200)).body);
const refused = async (who: Member, id: string) => {
  const { code, message } = errorOf((await get(who, id).expect(404)).body);
  return { code, message };
};
const setting = (key: string, on: boolean) =>
  h.db.sql`INSERT INTO settings (key, value, description)
           VALUES (${`features.${key}`}, ${JSON.stringify({ enabled: on })}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  k = conversationKit(h, '9437');
  owner = await k.homeowner('Asha Rao', 'homeowner');
  viewer = await k.homeowner('Vikram Rao', 'homeowner');
  stranger = await k.homeowner('Neha Jain', 'homeowner');
  pro = await k.verifiedPro('Ankit Sharma');
  await h.valkey.flushdb();
  for (const f of ['plan_studio', 'project_spine', 'project_record', 'mvx_project_words'])
    await setting(f, true);
  projectId = HomeProjectDetail.parse(
    (
      await request(h.app.getHttpServer())
        .post(`${API}/home-projects`)
        .set(bearer(owner.token))
        .send({ name: 'Our flat' })
        .expect(201)
    ).body,
  ).id;
  await h.db
    .sql`INSERT INTO project_members (project_id, user_id, role, status, invited_by, responded_at)
                 VALUES (${projectId}, ${viewer.userId}, 'viewer', 'active', ${owner.userId}, now())`;
  const { conversation } = await k.enquire(owner.token, pro.proId);
  const [job] = await h.db.sql<{ id: string }[]>`
    INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                          created_by_user_id, home_project_id)
    VALUES (${conversation.id}, ${owner.userId}, ${pro.proId}, 'Kitchen', 'proposed',
            ${pro.userId}, ${projectId}) RETURNING id`;
  jobId = job!.id;
  // Written straight to the tables: this route signs no picture, so it needs no photo storage.
  const [work] = await h.db.sql<{ id: string }[]>`
    INSERT INTO portfolio_projects (professional_id, title, category_id, status,
                                    rights_confirmed_at, published_at)
    SELECT ${pro.proId}, 'Living room', primary_category_id, 'published', now(), now()
      FROM professionals WHERE id = ${pro.proId} RETURNING id`;
  workId = work!.id;
  const [file] = await h.db.sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes,
                       scan_status, moderation_status, exif_stripped)
    VALUES (${pro.userId}, 'portfolio', 'incoming/ux-07', 'image/jpeg', 1000,
            'clean', 'approved', true) RETURNING id`;
  await h.db.sql`INSERT INTO portfolio_images (project_id, file_id, sort_order)
                 VALUES (${workId}, ${file!.id}, 1)`;
});
afterAll(async () => {
  await h?.close();
});

describe('resolve a project id (UX-07)', () => {
  it('a Project opens for its owner and an active member', async () => {
    for (const who of [owner, viewer])
      expect(await resolve(who, projectId)).toEqual({
        kind: 'project',
        id: projectId,
        project_id: projectId,
        href_hint: `/projects/${projectId}`,
      });
  });

  it('a Job opens for its two people; the professional is not told whose Project it is on', async () => {
    expect(await resolve(owner, jobId)).toEqual({
      kind: 'job',
      id: jobId,
      project_id: projectId,
      href_hint: `/projects/${projectId}/jobs/${jobId}`,
    });
    expect(await resolve(pro, jobId)).toEqual({
      kind: 'job',
      id: jobId,
      project_id: null,
      href_hint: null,
    });
  });

  it('public Portfolio work opens for any member', async () => {
    const found = await resolve(stranger, workId);
    expect(found.kind).toBe('portfolio_work');
    expect(found.href_hint).toMatch(new RegExp(`^/professionals/[^/]+/work/${workId}$`));
  });

  it('answers one identical 404 for a stranger, a removed member and an id that never existed', async () => {
    const never = await refused(stranger, randomUUID());
    expect(never.code).toBe('PROJECT_NOT_FOUND');
    expect(await refused(stranger, projectId)).toEqual(never);
    expect(await refused(stranger, jobId)).toEqual(never);
    // On the Project, but not one of the Job's two people.
    expect(await refused(viewer, jobId)).toEqual(never);
    expect(await refused(stranger, 'not-an-id')).toEqual(never);
    // UX-07 AC-4: four more ids that never existed bring the refused lookups to ten.
    for (let i = 0; i < 4; i++) expect(await refused(stranger, randomUUID())).toEqual(never);
    await h.db.sql`UPDATE project_members SET status = 'removed'
                    WHERE project_id = ${projectId} AND user_id = ${viewer.userId}`;
    expect(await refused(viewer, projectId)).toEqual(never);
  });

  it('hides Portfolio work with no public photo, or that is no longer public', async () => {
    await h.db
      .sql`UPDATE portfolio_images SET moderation_hidden_at = now() WHERE project_id = ${workId}`;
    expect((await refused(stranger, workId)).code).toBe('PROJECT_NOT_FOUND');
    await h.db
      .sql`UPDATE portfolio_images SET moderation_hidden_at = NULL WHERE project_id = ${workId}`;
    expect((await resolve(stranger, workId)).kind).toBe('portfolio_work');
    await h.db.sql`UPDATE portfolio_projects SET status = 'hidden' WHERE id = ${workId}`;
    expect((await refused(stranger, workId)).code).toBe('PROJECT_NOT_FOUND');
  });

  it('needs a session', async () => {
    await request(h.app.getHttpServer()).get(`${API}/resolve/project/${projectId}`).expect(401);
  });

  it('is 404 for everyone while the switch is off', async () => {
    await setting('mvx_project_words', false);
    expect((await refused(owner, projectId)).code).toBe('FEATURE_OFF');
    await setting('mvx_project_words', true);
  });
});
