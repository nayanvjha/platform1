import { z } from 'zod';
import { keptReads } from '../kept-reads';

const mockFiles = new Map<string, unknown>();
jest.mock('../../offline-cache', () => ({
  writeCache: (k: string, v: unknown) => void mockFiles.set(k, v),
  dropCache: (k: string) => void mockFiles.delete(k),
  readCache: (k: string, schema: z.ZodType) => {
    const parsed = schema.safeParse(mockFiles.get(k));
    return Promise.resolve(parsed.success ? { value: parsed.data, savedAt: 'x' } : null);
  },
}));

const ID = '00000000-0000-4000-8000-000000003001';
const schema = z.object({ name: z.string() });
const value = { name: 'TEST' };

describe('reads kept for offline', () => {
  beforeEach(() => mockFiles.clear());

  it.each([
    `/home-projects/${ID}`,
    `/home-projects/${ID}/assets?kind=board&limit=24`,
    `/catalogue/items/${ID}`,
    `/projects/${ID}/milestones`,
    `/projects/${ID}/estimates/3`,
    '/me/portfolio-consents',
    // UX-03 (phone walk 21 Dec): the Projects tab's lists stay readable offline.
    '/me/projects',
    '/home-projects?archived=true&limit=50',
  ])('%s opens from the phone', async (at) => {
    keptReads.write(at, value, 'tok');
    await expect(keptReads.read(at, schema, 'tok')).resolves.toEqual(value);
  });

  it.each([`/projects/${ID}/estimates/draft`, '/me', '/conversations', `/files/${ID}`])(
    '%s is not kept',
    async (at) => {
      keptReads.write(at, value, 'tok');
      expect(mockFiles.size).toBe(0);
      await expect(keptReads.read(at, schema, 'tok')).resolves.toBeNull();
    },
  );

  it('a conversation is never written to the phone, and never read by another session', async () => {
    const at = `/conversations/${ID}/messages?limit=30`;
    keptReads.write(at, value, 'tok');
    expect(mockFiles.size).toBe(0);
    await expect(keptReads.read(at, schema, 'tok')).resolves.toEqual(value);
    await expect(keptReads.read(at, schema, 'other')).resolves.toBeNull();
    await expect(keptReads.read(at, schema, 'tok')).resolves.toBeNull();
  });

  it('nothing is kept or read without a session, and a copy that no longer fits is ignored', async () => {
    const at = `/ideas/${ID}`;
    keptReads.write(at, value, null);
    expect(mockFiles.size).toBe(0);
    keptReads.write(at, { other: 1 }, 'tok');
    await expect(keptReads.read(at, schema, 'tok')).resolves.toBeNull();
  });
});
