import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as WebIdeas from '@/lib/web-ideas';
import { WEB_IDEAS_COPY as C } from './IdeasGrid';

const readFeed = vi.fn();
const readConcepts = vi.fn();
let studioOn = false;
vi.mock('@/lib/web-ideas', async (original) => ({
  ...(await original<typeof WebIdeas>()),
  ideasOn: () => Promise.resolve(true),
  readCities: () => Promise.resolve([]),
  readFeed: (...args: unknown[]) => readFeed(...args) as unknown,
  conceptsOpen: () => Promise.resolve(studioOn),
  readConcepts: (...args: unknown[]) => readConcepts(...args) as unknown,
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

describe('the filter "Made with Tatva AI" (PT-02 FR-6, D-SMC-16)', () => {
  const concept = (n: number, is_seed = false) => ({
    id: `c${n}`,
    title: `Imagined room ${n}`,
    image: { display: `/i/${n}`, w400: null, alt: 'A drawn room', width: 4, height: 3 },
    label: 'ai_concept',
    source_name: 'A Source',
    is_seed,
  });
  beforeEach(() => {
    studioOn = true;
    readFeed.mockReset();
    readConcepts.mockReset();
    readFeed.mockResolvedValue({ kind: 'ok', data: { data: [], next_cursor: null } });
    readConcepts.mockResolvedValue({
      kind: 'ok',
      data: { data: [concept(1), concept(2, true)], next_cursor: 'n2' },
    });
  });

  it('not picked: a link to it, and no concept is read', async () => {
    const out = await render({});
    expect(out).toContain('href="/ideas?made_with=tatva-ai"');
    expect(readConcepts).not.toHaveBeenCalled();
    expect(readFeed).toHaveBeenCalledTimes(1);
  });

  it('picked: only concepts, each labelled, no maker, and the feed is not read', async () => {
    const out = await render({ made_with: 'tatva-ai' });
    expect(readFeed).not.toHaveBeenCalled();
    const tiles = out.split('<li').slice(1);
    expect(tiles).toHaveLength(2);
    for (const t of tiles) {
      expect(t).toContain(C.concepts);
      expect(t).not.toContain('A Source');
      expect(t).not.toMatch(/\bBy /);
    }
    expect(tiles[1]).toContain(C.sample);
    expect(out).toContain('aria-current="true"');
    expect(out).toContain('href="/ideas?made_with=tatva-ai&amp;cursor=n2"');
  });

  it('empty and failed say so, with a way on', async () => {
    readConcepts.mockResolvedValue({ kind: 'ok', data: { data: [], next_cursor: null } });
    expect(await render({ made_with: 'tatva-ai' })).toContain(C.conceptsBack);
    readConcepts.mockResolvedValue({ kind: 'failed', status: 500 });
    expect(await render({ made_with: 'tatva-ai' })).toContain(C.retry);
  });

  it('Studio off: no link, and the address shows the plain feed', async () => {
    studioOn = false;
    const out = await render({ made_with: 'tatva-ai' });
    expect(out).not.toContain(C.concepts);
    expect(readConcepts).not.toHaveBeenCalled();
    expect(readFeed).toHaveBeenCalledTimes(1);
  });
});
