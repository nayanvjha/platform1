import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type * as WebIdeas from '@/lib/web-ideas';
import { WEB_IDEAS_COPY as C } from './IdeasGrid';

const readFeed = vi.fn();
vi.mock('@/lib/web-ideas', async (original) => ({
  ...(await original<typeof WebIdeas>()),
  ideasOn: () => Promise.resolve(true),
  readCities: () => Promise.resolve([]),
  readFeed: (...args: unknown[]) => readFeed(...args) as unknown,
}));

const { default: IdeasPage } = await import('@/app/site/ideas/page');

const render = async (sp: Record<string, string>) =>
  renderToStaticMarkup((await IdeasPage({ searchParams: Promise.resolve(sp) })) as ReactElement);

describe('web Ideas page states', () => {
  it('a failed feed offers Try again at the same filtered address', async () => {
    readFeed.mockResolvedValue({ kind: 'failed', status: 500 });
    const out = await render({ budget: 'comfort', cursor: 'n2' });
    expect(out).toContain('role="status"');
    expect(out).toContain('href="/ideas?budget=comfort&amp;cursor=n2"');
    expect(out).toContain(C.retry);
  });

  it('an empty filtered feed offers to clear the filters and no retry', async () => {
    readFeed.mockResolvedValue({ kind: 'ok', data: { data: [], next_cursor: null } });
    const out = await render({ budget: 'comfort' });
    expect(out).toContain(C.clear);
    expect(out).not.toContain(C.retry);
  });
});
