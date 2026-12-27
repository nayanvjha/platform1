import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as WebIdeas from '@/lib/web-ideas';
import { WEB_IDEAS_COPY as C } from './IdeasGrid';

const readFeed = vi.fn();
const readConcepts = vi.fn();
const readConcept = vi.fn();
const readMemberConcepts = vi.fn();
let studioOn = false;
vi.mock('@/lib/web-ideas', async (original) => ({
  ...(await original<typeof WebIdeas>()),
  ideasOn: () => Promise.resolve(true),
  readCities: () => Promise.resolve([]),
  readFeed: (...args: unknown[]) => readFeed(...args) as unknown,
  conceptsOpen: () => Promise.resolve(studioOn),
  readConcepts: (...args: unknown[]) => readConcepts(...args) as unknown,
  readConcept: (...args: unknown[]) => readConcept(...args) as unknown,
  readMemberConcepts: (...args: unknown[]) => readMemberConcepts(...args) as unknown,
}));

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));

const { default: IdeasPage } = await import('@/app/site/ideas/page');
const { default: ConceptPage, generateMetadata } =
  await import('@/app/site/ideas/tatva-ai/[id]/page');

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
    readMemberConcepts.mockReset();
    readMemberConcepts.mockResolvedValue({ kind: 'gone' });
    readFeed.mockResolvedValue({ kind: 'ok', data: { data: [], next_cursor: null } });
    readConcepts.mockResolvedValue({
      kind: 'ok',
      data: { data: [concept(1), concept(2, true)], next_cursor: 'n2' },
    });
  });

  const member = (n: number) => ({
    id: `m${n}`,
    title: `Member room ${n}`,
    display_name: 'Asha K.',
    label: C.concepts,
    published_at: '2026-12-27T06:00:00.000Z',
    image: { url: `https://img.test/${n}.jpg`, width: 4, height: 3 },
  });

  it("members' own come first, each with the label, and open their public page (PT-08 FR-5)", async () => {
    readMemberConcepts.mockResolvedValue({
      kind: 'ok',
      data: { data: [member(1)], next_cursor: 'm2' },
    });
    const out = await render({ made_with: 'tatva-ai' });
    expect(out.indexOf('Member room 1')).toBeLessThan(out.indexOf('Imagined room 1'));
    expect(out).toContain('href="/p/m1"');
    expect(out).toContain('By Asha K.');
    expect(out).toContain('href="/ideas?made_with=tatva-ai&amp;from=members&amp;cursor=m2"');
    const next = await render({ made_with: 'tatva-ai', from: 'members', cursor: 'm2' });
    expect(readMemberConcepts).toHaveBeenLastCalledWith('m2');
    expect(next).toContain('Member room 1');
    expect(next).not.toContain('Imagined room');
  });

  it('nothing of members is drawn while publishing is off, nor on a later page', async () => {
    expect(await render({ made_with: 'tatva-ai' })).not.toContain(C.conceptsMembers);
    readMemberConcepts.mockClear();
    await render({ made_with: 'tatva-ai', cursor: 'n2' });
    expect(readMemberConcepts).not.toHaveBeenCalled();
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
    expect(tiles[0]).toContain('href="/ideas/tatva-ai/c1"');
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

  describe('one picture on its own page', () => {
    const ID = '00000000-0000-4000-8000-000000000001';
    const open = async (id = ID) =>
      renderToStaticMarkup(
        (await ConceptPage({ params: Promise.resolve({ id }) })) as ReactElement,
      );
    const answer = (over: object = {}) =>
      readConcept.mockResolvedValue({
        kind: 'ok',
        data: { ...concept(1), summary: 'A calm room.', colours: [], related: [], ...over },
      });

    it('is labelled, names no maker, and shows only other concepts below', async () => {
      answer({
        related: [
          { kind: 'library_design', design: concept(2) },
          { kind: 'library_design', design: { ...concept(3), label: 'licensed' } },
          { kind: 'idea_design', design: { id: 'i4', title: 'A real room' } },
        ],
      });
      const out = await open();
      expect(out).toContain('Imagined room 1');
      expect(out).toContain(C.concepts);
      expect(out).toContain(C.conceptNote);
      expect(out).toContain('Imagined room 2');
      expect(out).not.toMatch(/Imagined room 3|A real room|A Source|\bBy /);
    });

    it('a shared link previews the picture with its label, and names nothing else', async () => {
      const preview = (id = ID) => generateMetadata({ params: Promise.resolve({ id }) });
      answer();
      const meta = await preview();
      expect(meta.openGraph).toMatchObject({
        title: `${C.concepts}: Imagined room 1`,
        description: C.conceptNote,
      });
      expect(JSON.stringify(meta.openGraph?.images)).toContain(concept(1).image.display);
      expect(meta.robots).toEqual({ index: false, follow: false });
      answer({ label: 'licensed' });
      expect(await preview()).not.toHaveProperty('openGraph');
      studioOn = false;
      readConcept.mockClear();
      expect(await preview()).not.toHaveProperty('openGraph');
      expect(readConcept).not.toHaveBeenCalled();
    });

    it('a licensed photo, a missing one or a bad address is not found', async () => {
      answer({ label: 'licensed' });
      await expect(open()).rejects.toThrow('NOT_FOUND');
      readConcept.mockResolvedValue({ kind: 'failed', status: 404 });
      await expect(open()).rejects.toThrow('NOT_FOUND');
      readConcept.mockClear();
      await expect(open('nope')).rejects.toThrow('NOT_FOUND');
      expect(readConcept).not.toHaveBeenCalled();
    });

    it('Studio off: not available, and nothing is read', async () => {
      studioOn = false;
      readConcept.mockClear();
      expect(await open()).not.toContain('Imagined room');
      expect(readConcept).not.toHaveBeenCalled();
    });
  });
});
