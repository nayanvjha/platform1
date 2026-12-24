import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RouteCatalogue } from '../src/common/access/route-catalogue';
import { createHarness, type Harness } from './harness';
import { ADMIN_ORIGIN } from './staff-session';

/**
 * QA-08 FR-2, the signed-out part for every route, writes included: each route that needs a member or
 * a staff session answers 401 to a caller with neither. The list comes from the running application,
 * so a new route is covered the moment it exists.
 */
let h: Harness;
beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
});
afterAll(async () => {
  await h?.close();
});

describe('signed out', () => {
  it('reads 401 on every route that needs a session', async () => {
    const guarded = h.app
      .get(RouteCatalogue)
      .routes()
      .filter((r) => r.access?.auth === 'session' || r.access?.auth === 'staff');
    expect(guarded.length).toBeGreaterThan(500);
    const open: string[] = [];
    for (const r of guarded) {
      const method = r.method.toLowerCase() as 'get' | 'put' | 'post' | 'patch' | 'delete';
      const path = r.path.replace(/:\w+/g, () => randomUUID());
      const call = request(h.app.getHttpServer())[method](path);
      // The console's own origin, so the answer is about the missing session, not a foreign page.
      if (r.path.startsWith('/api/v1/admin')) void call.set('Origin', ADMIN_ORIGIN);
      const { status } = await call;
      if (status !== 401) open.push(`${r.method} ${r.path} ${status}`);
    }
    expect(open).toEqual([]);
  });
});
