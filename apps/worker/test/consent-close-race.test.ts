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
  it('waits for the publish and then hides the project', async () => {
    const homeowner = await newUser(temp.sql, '+919800004201');
    const owner = await newUser(temp.sql, '+919800004202');
    const [category] = await temp.sql<
      { id: string }[]
    >`SELECT id FROM categories WHERE slug = 'painters'`;
    const [pro] = await temp.sql<{ id: string }[]>`
      INSERT INTO professionals (user_id, slug, display_name, primary_category_id)
      VALUES (${owner}, 'consent-race', 'TEST studio', ${category!.id}) RETURNING id`;
    const [project] = await temp.sql<{ id: string }[]>`
      INSERT INTO portfolio_projects (professional_id, category_id, title, rights_confirmed_at)
      VALUES (${pro!.id}, ${category!.id}, 'TEST kitchen', now()) RETURNING id`;
    await temp.sql`
      INSERT INTO portfolio_consents (portfolio_project_id, professional_id, homeowner_user_id, status,
                                      wording_version, image_ids, content_sha256, granted_at)
      VALUES (${project!.id}, ${pro!.id}, ${homeowner}, 'granted', 'test',
              ARRAY[gen_random_uuid()], repeat('a', 64), now())`;

    let release!: () => void;
    let locked!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const ready = new Promise<void>((r) => (locked = r));
    const publisher = temp.sql.begin(async (tx) => {
      await tx`SELECT 1 FROM portfolio_projects WHERE id = ${project!.id} FOR UPDATE`;
      await tx`UPDATE portfolio_projects SET status = 'published', published_at = now()
                WHERE id = ${project!.id}`;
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
      SELECT status FROM portfolio_projects WHERE id = ${project!.id}`;
    expect(after!.status).toBe('hidden');
  });
});
