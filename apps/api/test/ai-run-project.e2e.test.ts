import { type AiRunList, AiRunSummary, CLIENT_FEATURE, HEADER } from '@tatva/contracts';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/** 047, 058: a Tatva AI run says which home project it was made for, to the builds that can read it. */

let h: Harness;
let me: { token: string; userId: string };
let other: { token: string; userId: string };

const server = () => h.app.getHttpServer();
const get = (path: string, features?: string) => {
  const r = request(server()).get(`/api/v1${path}`).set(bearer(me.token));
  return features ? r.set(HEADER.clientFeatures, features) : r;
};
async function project(owner: string, name: string): Promise<string> {
  const id = randomUUID();
  await h.db
    .sql`INSERT INTO home_projects (id, owner_user_id, name) VALUES (${id}, ${owner}, ${name})`;
  return id;
}
async function run(projectId: string | null): Promise<string> {
  const id = randomUUID();
  await h.db.sql`
    INSERT INTO ai_runs (id, user_id, capability, status, prompt_version, input_hash, consent_version,
                         data_left_india, project_id)
    VALUES (${id}, ${me.userId}, 'image_generate', 'done', 'v1', ${randomUUID().replaceAll('-', '').repeat(2)},
            'v1', false, ${projectId})`;
  return id;
}
const named = async (runId: string) => {
  const list = await get('/ai/runs', CLIENT_FEATURE.aiRunProject).expect(200);
  const row = (list.body as AiRunList).data.find((r) => r.id === runId)!;
  const one = await get(`/ai/runs/${runId}`, CLIENT_FEATURE.aiRunProject).expect(200);
  expect((one.body as { project_name?: string | null }).project_name).toBe(row.project_name);
  return row.project_name;
};

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  const member = memberFactory(h, '9878');
  me = await member('Kavya Iyer', 'homeowner');
  other = await member('Rohan Iyer', 'homeowner');
  await h.db.sql`
    INSERT INTO settings (key, value, description) VALUES ('features.ai', '{"enabled": true}'::jsonb, 'test')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  await h.db.sql`DELETE FROM ai_runs`;
});

describe('the project on a Tatva AI run', () => {
  it('names the project of a run, and says null for a run made for none', async () => {
    const mine = await run(await project(me.userId, 'TEST Rao residence'));
    const none = await run(null);
    expect(await named(mine)).toBe('TEST Rao residence');
    expect(await named(none)).toBeNull();
  });

  it('sends an older build exactly the shape it parses', async () => {
    const id = await run(await project(me.userId, 'TEST Rao residence'));
    const list = await get('/ai/runs').expect(200);
    const row = (list.body as AiRunList).data[0]!;
    expect(Object.keys(row)).not.toContain('project_name');
    expect(AiRunSummary.omit({ project_name: true }).strict().safeParse(row).success).toBe(true);
    const one = await get(`/ai/runs/${id}`).expect(200);
    expect(Object.keys(one.body as object)).not.toContain('project_name');
  });

  it('carries the picture of a run for a build that shows it, and none once it is deleted', async () => {
    const id = await run(null);
    const file = randomUUID();
    const key = `ai/${file}`;
    await h.db.sql`
      INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                         variants, scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind)
      VALUES (${file}, ${me.userId}, 'ai_output', 'private', ${key}, 'image/jpeg', 100, 10, 10, ${'d'.repeat(64)},
              ${JSON.stringify({ original: key, display: key, thumb: key })}::jsonb, 'clean', 'pending', true, now(),
              'ai_output')`;
    await h.db.sql`
      INSERT INTO ai_run_outputs (id, run_id, variant_index, file_id) VALUES (${randomUUID()}, ${id}, 0, ${file})`;
    const first = async (features?: string) =>
      ((await get('/ai/runs', features).expect(200)).body as AiRunList).data[0]!;
    expect(await first()).not.toHaveProperty('cover_file_id');
    expect(AiRunSummary.parse(await first(CLIENT_FEATURE.aiRunCover)).cover_file_id).toBe(file);
    await h.db.sql`UPDATE files SET deleted_at = now() WHERE id = ${file}`;
    expect((await first(CLIENT_FEATURE.aiRunCover)).cover_file_id).toBeNull();
  });

  it("names someone else's project only while the member is on it", async () => {
    const theirs = await project(other.userId, 'TEST Shared home');
    const id = await run(theirs);
    expect(await named(id)).toBeNull();
    await h.db.sql`
      INSERT INTO project_members (project_id, user_id, role, status, invited_by)
      VALUES (${theirs}, ${me.userId}, 'viewer', 'active', ${other.userId})`;
    expect(await named(id)).toBe('TEST Shared home');
    await h.db.sql`UPDATE project_members SET status = 'removed' WHERE project_id = ${theirs}`;
    expect(await named(id)).toBeNull();
  });

  it('does not name a deleted project', async () => {
    const gone = await project(me.userId, 'TEST Gone');
    const id = await run(gone);
    await h.db.sql`UPDATE home_projects SET deleted_at = now() WHERE id = ${gone}`;
    expect(await named(id)).toBeNull();
  });

  it('reaches the project through the room design a run was made in', async () => {
    const home = await project(me.userId, 'TEST Through the design');
    const [design] = await h.db.sql<{ id: string }[]>`
      INSERT INTO design_projects (owner_user_id, title, room_type, home_project_id)
      VALUES (${me.userId}, 'TEST Living room', 'living', ${home}) RETURNING id`;
    const [spec] = await h.db.sql<{ id: string }[]>`
      INSERT INTO workspace_specs (project_id, user_id, spec, compiler_version, prompt_version)
      VALUES (${design!.id}, ${me.userId}, '{}'::jsonb, '11', 'c11') RETURNING id`;
    const id = await run(null);
    await h.db.sql`UPDATE ai_runs SET spec_id = ${spec!.id} WHERE id = ${id}`;
    expect(await named(id)).toBe('TEST Through the design');
  });
});
