import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

/** SMC-02 (ADM-35): a template that cannot be read is not the same as one that does not exist. */
const answer = vi.hoisted(() => ({ status: 500 }));
vi.mock('@/lib/admin-api', () => ({
  adminGet: () => Promise.resolve({ ok: false, status: answer.status }),
}));
vi.mock('@/lib/admin-session', () => ({
  requireStaff: () => Promise.resolve({ role: 'ops' }),
  signInAgain: () => Promise.reject(new Error('SIGN_IN')),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
const { default: TemplatePage } = await import('./[id]/page');
const open = (status: number) => {
  answer.status = status;
  return TemplatePage({ params: Promise.resolve({ id: 'a' }) });
};

describe('a board template that cannot be shown', () => {
  it.each([403, 500])('says it could not be loaded after a %d', async (status) => {
    expect(renderToStaticMarkup(await open(status))).toContain('load this template');
  });

  it('is "not found" only when the server says so, and asks to sign in again after a 401', async () => {
    await expect(open(404)).rejects.toThrow('NOT_FOUND');
    await expect(open(401)).rejects.toThrow('SIGN_IN');
  });
});
