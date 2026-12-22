import { createTempDatabase } from '@tatva/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runFilePurge } from '../src/media/purge-files';
import { fileDeleted, MemoryStorage, newFile, newUser } from './ard-helpers';

/** J-15 with claim evidence, and with a row something still points at. */

type TempDb = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: TempDb;
let owner: string;

beforeAll(async () => {
  temp = await createTempDatabase();
  owner = await newUser(temp.sql, '+919800004101');
});
afterAll(async () => {
  await temp?.drop();
});

const exists = async (id: string) =>
  (await temp.sql`SELECT 1 FROM files WHERE id = ${id}`).length === 1;

describe('J-15 claim evidence', () => {
  it('neither marks nor removes a file a claim names', async () => {
    const [category] = await temp.sql<
      { id: string }[]
    >`SELECT id FROM categories WHERE slug = 'painters'`;
    const [pro] = await temp.sql<{ id: string }[]>`
      INSERT INTO professionals (user_id, slug, display_name, primary_category_id)
      VALUES (${owner}, 'purge-claim', 'TEST studio', ${category!.id}) RETURNING id`;
    const claim = (value: string, file: string) => temp.sql`
      INSERT INTO professional_claims (professional_id, kind, value, state, evidence_file_id)
      VALUES (${pro!.id}, 'award', ${value}, 'submitted', ${file})`;
    const live = await newFile(temp.sql, owner, 'verification', { daysOld: 2 });
    const marked = await newFile(temp.sql, owner, 'verification', { daysOld: 2, deleted: true });
    const unused = await newFile(temp.sql, owner, 'verification', { daysOld: 2 });
    await claim('TEST one', live);
    await claim('TEST two', marked);

    const storage = new MemoryStorage();
    await runFilePurge(temp.sql, storage.asStorage());

    expect(await fileDeleted(temp.sql, live)).toBe(false);
    expect(await exists(marked)).toBe(true);
    expect(await exists(unused)).toBe(false);
    expect(storage.removed.filter((k) => k.includes(live) || k.includes(marked))).toEqual([]);
  });

  it('leaves a pointed-at file whole, logs it by id and carries on with the rest', async () => {
    await temp.sql`CREATE TABLE test_file_hold (
                     file_id uuid NOT NULL REFERENCES files(id) ON DELETE RESTRICT)`;
    const held = await newFile(temp.sql, owner, 'ai_input', { daysOld: 3, deleted: true });
    const free = await newFile(temp.sql, owner, 'ai_input', { daysOld: 2, deleted: true });
    await temp.sql`INSERT INTO test_file_hold (file_id) VALUES (${held})`;

    const storage = new MemoryStorage();
    const warn = vi.fn();
    await runFilePurge(temp.sql, storage.asStorage(), 200, { warn });

    expect(await exists(held)).toBe(true);
    expect(storage.removed.filter((k) => k.includes(held))).toEqual([]);
    expect(await exists(free)).toBe(false);
    expect(warn).toHaveBeenCalledWith({ fileId: held, code: '23503' }, 'file purge failed');
  });
});
