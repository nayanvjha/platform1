import { z } from 'zod';
import {
  cacheFileName,
  dropCache,
  readCache,
  setCacheScope,
  wipeCache,
  writeCache,
} from './offline-cache';

/**
 * R-06: the offline copies carry job titles, milestone and snag titles, people's names and dates,
 * so they must be scoped to the account that fetched them and must not outlive the session.
 *
 * This was found because FC-16 asked the founder whether job records may be kept on the phone while
 * they were already being kept, unscoped, for 24 hours past sign-out. These tests pin both halves.
 */

const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => {
  class File {
    name: string;
    constructor(_d: unknown, name: string) {
      this.name = name;
    }
    get exists() {
      return mockFiles.has(this.name);
    }
    create() {
      mockFiles.set(this.name, '');
    }
    write(s: string) {
      mockFiles.set(this.name, s);
    }
    text() {
      return Promise.resolve(mockFiles.get(this.name) ?? '');
    }
    delete() {
      mockFiles.delete(this.name);
    }
  }
  class Directory {
    list() {
      return [...mockFiles.keys()].map((n) => new File(null, n));
    }
  }
  return { Paths: { cache: {} }, File, Directory };
});

const Snapshot = z.object({ title: z.string() });
const KEY = 'activity:00000000-0000-4000-8000-000000000001';
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

beforeEach(() => {
  mockFiles.clear();
  setCacheScope(null);
});

describe('offline cache, per account (R-06)', () => {
  it('writes a copy for the signed-in account and reads it back', async () => {
    setCacheScope(A);
    writeCache(KEY, { title: 'Kitchen and living room' });
    const copy = await readCache(KEY, Snapshot);
    expect(copy?.value.title).toBe('Kitchen and living room');
  });

  it("does not serve one account's copy to the next person on the same phone", async () => {
    setCacheScope(A);
    writeCache(KEY, { title: 'Kitchen and living room' });
    expect(mockFiles.size).toBe(1);

    // The same key, a different account: the file name differs, so the read misses even though
    // the first account's file is still on disk.
    setCacheScope(A);
    const nameForA = cacheFileName(KEY);
    setCacheScope(B);
    const nameForB = cacheFileName(KEY);
    expect(nameForB).not.toBe(nameForA);
    expect(await readCache(KEY, Snapshot)).toBeNull();
  });

  it('keeps a signed-out copy apart from a signed-in one', async () => {
    setCacheScope(null);
    writeCache(KEY, { title: 'Signed out' });
    setCacheScope(A);
    expect(await readCache(KEY, Snapshot)).toBeNull();
  });

  it('wipes every account copy, which is what sign-out needs', () => {
    setCacheScope(A);
    writeCache(KEY, { title: 'A job' });
    writeCache('list:{}', { title: 'A list' });
    setCacheScope(B);
    writeCache(KEY, { title: 'B job' });
    expect(mockFiles.size).toBe(3);

    wipeCache();
    expect(mockFiles.size).toBe(0);
  });

  it('leaves files this module did not write', () => {
    mockFiles.set('someone-elses-file.json', '{}');
    setCacheScope(A);
    writeCache(KEY, { title: 'A job' });
    wipeCache();
    expect([...mockFiles.keys()]).toEqual(['someone-elses-file.json']);
  });

  it('a copy written before sign-out is gone after it, and the read misses', async () => {
    setCacheScope(A);
    writeCache(KEY, { title: 'Kitchen and living room' });
    expect(await readCache(KEY, Snapshot)).not.toBeNull();

    // What `forget()` does: wipe, then clear the scope.
    wipeCache();
    setCacheScope(null);
    expect(mockFiles.size).toBe(0);

    // And signing in as someone else finds nothing.
    setCacheScope(B);
    expect(await readCache(KEY, Snapshot)).toBeNull();
  });

  it('still forgets one copy by key', async () => {
    setCacheScope(A);
    writeCache(KEY, { title: 'A job' });
    dropCache(KEY);
    expect(await readCache(KEY, Snapshot)).toBeNull();
  });
});
