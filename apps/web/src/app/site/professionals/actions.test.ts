import { beforeEach, expect, it, vi } from 'vitest';

/** HZ-06: the live count is a read of the directory, and the pincode is only ever in its body. */
const visitorPost = vi.fn();
const set = vi.fn();
vi.mock('@/lib/signed-in', () => ({
  visitorPost: (...a: unknown[]) => visitorPost(...a) as unknown,
}));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ set, delete: vi.fn() }) }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
const { countFilters } = await import('./actions');

const form = (entries: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.append(k, v);
  return f;
};
beforeEach(() => {
  visitorPost.mockReset();
});

it('asks for the count alone, with the pincode in the body and nothing kept', async () => {
  visitorPost.mockResolvedValue({ kind: 'ok', data: { count: 14 } });
  expect(await countFilters(form({ budget: '5_to_15l', pincode: '560034' }))).toBe(14);
  const [path, body] = visitorPost.mock.calls[0]!;
  expect(path).toBe('/professionals/directory');
  expect(body).toMatchObject({ budget_band: '5_to_15l', pincode: '560034', count_only: true });
  expect(body).not.toHaveProperty('limit');
  expect(set).not.toHaveBeenCalled();
});

it('is null when the count cannot be read', async () => {
  visitorPost.mockResolvedValue({ kind: 'failed', status: 429 });
  expect(await countFilters(form({}))).toBeNull();
});
