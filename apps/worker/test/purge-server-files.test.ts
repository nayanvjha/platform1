import { createTempDatabase } from '@tatva/db/testing';
import type { Storage } from '@tatva/storage';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { runFilePurge } from '../src/media/purge-files';

// Phone walk 29 Dec 2026: an issued drawing lost its file a day after it was made, because a file
// the server writes has no upload time and was taken for an upload that never finished.
let temp: Awaited<ReturnType<typeof createTempDatabase>>;
beforeAll(async () => {
  temp = await createTempDatabase();
});
afterAll(async () => {
  await temp?.drop();
});

it('keeps drawings, handover packs and quote PDFs after a day; still clears what is abandoned or deleted', async () => {
  const [user] = await temp.sql<{ id: string }[]>`
    INSERT INTO users (phone, name, status, active_role)
    VALUES ('+919800000901', 'Test Owner', 'active', 'homeowner') RETURNING id`;
  const add = async (purpose: string, key: string, deleted = false) => {
    const [f] = await temp.sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status, exif_stripped,
                         moderation_status, created_at, deleted_at)
      VALUES (${user!.id}, ${purpose}, ${key}, 'application/pdf', 10, 'clean', true, 'approved',
              now() - interval '3 days', ${deleted ? temp.sql`now()` : null})
      RETURNING id`;
    return f!.id;
  };
  const kept = [
    await add('drawing_issue', 'exports/issues/a/issued.pdf'),
    await add('project_export', 'exports/projects/a.pdf'),
    await add('project_export', 'exports/estimates/a.pdf'),
  ];
  const gone = [
    await add('drawing_issue', 'exports/issues/b/issued.pdf', true),
    await add('portfolio', 'incoming/never-finished'),
  ];
  const removed: string[] = [];
  const storage = {
    remove: (key: string) => {
      removed.push(key);
      return Promise.resolve();
    },
  } as unknown as Storage;
  await runFilePurge(temp.sql, storage);
  const left = await temp.sql<{ id: string }[]>`
    SELECT id FROM files WHERE id IN ${temp.sql([...kept, ...gone])}`;
  expect(left.map((f) => f.id).sort()).toEqual([...kept].sort());
  expect(removed).toContain('exports/issues/b/issued.pdf');
  expect(removed).not.toContain('exports/issues/a/issued.pdf');
});
