import { createTempDatabase } from '@tatva/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closePortfolioConsents } from '../src/jobs/deletion';
import { newUser } from './ard-helpers';

/** J-10 closing an account withdraws consent while a publish of that project is still committing. */

type TempDb = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: TempDb;
beforeAll(async () => {
  temp = await createTempDatabase();
});
afterAll(async () => {
  await temp?.drop();
});

describe('J-10 consent close against a publish in flight', () => {
  /** A homeowner's agreement to one portfolio project, with its people. */
  async function agreed(slug: string, phones: [string, string], status = 'draft') {
    const homeowner = await newUser(temp.sql, phones[0]);
    const owner = await newUser(temp.sql, phones[1]);
    const [category] = await temp.sql<
      { id: string }[]
    >`SELECT id FROM categories WHERE slug = 'painters'`;
    const [pro] = await temp.sql<{ id: string }[]>`
      INSERT INTO professionals (user_id, slug, display_name, primary_category_id)
      VALUES (${owner}, ${slug}, 'TEST studio', ${category!.id}) RETURNING id`;
    const [project] = await temp.sql<{ id: string }[]>`
      INSERT INTO portfolio_projects (professional_id, category_id, title, rights_confirmed_at,
                                      status, published_at)
      VALUES (${pro!.id}, ${category!.id}, 'TEST kitchen', now(), ${status},
              CASE WHEN ${status} = 'published' THEN now() END) RETURNING id`;
    const [consent] = await temp.sql<{ id: string }[]>`
      INSERT INTO portfolio_consents (portfolio_project_id, professional_id, homeowner_user_id, status,
                                      wording_version, image_ids, content_sha256, granted_at)
      VALUES (${project!.id}, ${pro!.id}, ${homeowner}, 'granted', 'test',
              ARRAY[gen_random_uuid()], repeat('a', 64), now()) RETURNING id`;
    return { homeowner, project: project!, consent: consent! };
  }

  it('takes the project before the consent, as the API does, so both finish', async () => {
    const { homeowner, project, consent } = await agreed(
      'consent-order',
      ['+919800004203', '+919800004204'],
      'published',
    );
    let closing!: Promise<unknown>;
    await temp.sql.begin(async (tx) => {
      await tx`SELECT 1 FROM portfolio_projects WHERE id = ${project.id} FOR UPDATE`;
      closing = temp.sql.begin((other) => closePortfolioConsents(other, homeowner));
      closing.catch(() => undefined);
      let waits = 0;
      for (let i = 0; i < 200 && waits === 0; i += 1) {
        await new Promise((r) => setTimeout(r, 25));
        const [w] = await temp.sql<{ n: number }[]>`
          SELECT count(*)::int AS n FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`;
        waits = w!.n;
      }
      expect(waits).toBeGreaterThan(0);
      await tx`SELECT 1 FROM portfolio_consents WHERE id = ${consent.id} FOR UPDATE`;
    });
    await closing;
    const [after] = await temp.sql<{ project: string; consent: string }[]>`
      SELECT p.status AS project, c.status AS consent
        FROM portfolio_projects p JOIN portfolio_consents c ON c.portfolio_project_id = p.id
       WHERE p.id = ${project.id}`;
    expect(after).toEqual({ project: 'hidden', consent: 'revoked' });
  });

  it('waits for the publish and then hides the project', async () => {
    const { homeowner, project } = await agreed('consent-race', ['+919800004201', '+919800004202']);

    let release!: () => void;
    let locked!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const ready = new Promise<void>((r) => (locked = r));
    const publisher = temp.sql.begin(async (tx) => {
      await tx`SELECT 1 FROM portfolio_projects WHERE id = ${project.id} FOR UPDATE`;
      await tx`UPDATE portfolio_projects SET status = 'published', published_at = now()
                WHERE id = ${project.id}`;
      locked();
      await held;
    });
    await ready;
    const closing = temp.sql.begin((tx) => closePortfolioConsents(tx, homeowner));
    await new Promise((r) => setTimeout(r, 750));
    release();
    await publisher;
    await closing;
    const [after] = await temp.sql<{ status: string }[]>`
      SELECT status FROM portfolio_projects WHERE id = ${project.id}`;
    expect(after!.status).toBe('hidden');
  });
});
