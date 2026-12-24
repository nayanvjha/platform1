import { HomeProjectDetail } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/** QA-08: a stranger can undo no "Not needed" mark. Names are test fixtures. */
let h: Harness;
beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
});
afterAll(async () => {
  await h?.close();
});

describe('undoing "Not needed"', () => {
  it('is 404 to a stranger and 200 to the owner', async () => {
    for (const f of ['plan_studio', 'project_spine', 'mvx_brain_panel'])
      await h.db.sql`
        INSERT INTO settings (key, value, description)
        VALUES (${`features.${f}`}, '{"enabled":true}'::jsonb, 'test')
        ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
    const member = memberFactory(h, '94331');
    const owner = await member('Asha Rao', 'homeowner');
    await h.valkey.flushdb();
    const stranger = await member('Neha Jain', 'homeowner');
    const post = (token: string, path: string, body: object = {}) =>
      request(h.app.getHttpServer()).post(`/api/v1${path}`).set(bearer(token)).send(body);
    const made = await post(owner.token, '/home-projects', { name: 'Our flat' }).expect(201);
    const { id } = HomeProjectDetail.parse(made.body);
    const stage = `/home-projects/${id}/journey/stages/plan`;
    await post(owner.token, `${stage}/skip`).expect(200);
    await post(stranger.token, `${stage}/unskip`).expect(404);
    await post(owner.token, `${stage}/unskip`).expect(200);
  });
});
