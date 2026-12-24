import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { staffSession } from './staff-session';
import { verificationKit } from './verification';

/**
 * HZ-03 AC-7: migration 0214 turns every number and qualification staff had already checked into a
 * verified claim, once, and leaves the unchecked ones alone. The two statements are read from the
 * migration itself and run over rows made to look like the ones that were there before it.
 */
let h: Harness;
beforeAll(async () => {
  h = await createHarness({ valkeyDb: 8 });
});
afterAll(async () => {
  await h?.close();
});

it('makes one verified claim for each checked record, and none for the rest', async () => {
  const kit = verificationKit(h, '92321');
  await staffSession(h, 'ops-backfill@tatva.test', 'ops');
  const [staff] = await h.db.sql<{ id: string }[]>`
    SELECT id FROM staff WHERE email = 'ops-backfill@tatva.test'`;
  const pros: string[] = [];
  for (const name of ['One', 'Two', 'Three', 'Four'])
    pros.push((await kit.professional(`TEST Backfill ${name}`, { primary: 'architects' })).proId);
  for (const [i, id] of pros.entries()) {
    const checked = i < 3;
    await h.db.sql`
      UPDATE professionals SET coa_registration_no = ${`CA/2015/1000${i}`},
             coa_checked_at = ${checked ? new Date().toISOString() : null},
             coa_checked_by_staff_id = ${checked ? staff!.id : null}
       WHERE id = ${id}`;
    await h.db.sql`
      INSERT INTO professional_qualifications (professional_id, kind, title, checked_at, checked_by_staff_id)
      VALUES (${id}, 'degree', 'B.Arch', ${checked ? new Date().toISOString() : null}, ${checked ? staff!.id : null})`;
  }
  await h.db.sql`DELETE FROM professional_claims WHERE professional_id = ANY(${pros})`;

  const file = readFileSync(
    join(__dirname, '../../../packages/db/migrations/0214_professional_claims.sql'),
    'utf8',
  );
  const backfill = file.slice(file.indexOf('-- Backfill:'));
  expect(backfill.match(/INSERT INTO professional_claims/g)).toHaveLength(2);
  const claims = () => h.db.sql<{ professional_id: string; kind: string; state: string }[]>`
    SELECT professional_id, kind::text, state::text FROM professional_claims
     WHERE professional_id = ANY(${pros}) ORDER BY professional_id, kind`;
  await h.db.sql.unsafe(backfill);
  const first = await claims();
  expect(first).toHaveLength(6);
  expect(first.every((c) => c.state === 'verified')).toBe(true);
  expect(first.some((c) => c.professional_id === pros[3])).toBe(false);
  // Run again, it adds nothing.
  await h.db.sql.unsafe(backfill);
  expect(await claims()).toEqual(first);
});
