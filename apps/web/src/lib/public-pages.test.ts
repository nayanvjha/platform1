import { StudioSearchResult } from '@tatva/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loadBadges,
  loadCardBadges,
  loadClaims,
  loadProfile,
  loadProof,
  loadProject,
  loadReviews,
} from './public-pages';
import { visitorPost } from './signed-in';
import {
  memberOrderOn,
  readConcepts,
  readFeed,
  readIdea,
  readMemberFeed,
  readRelated,
} from './web-ideas';

const read = vi.fn((_path: string, _extra?: Record<string, string>): Promise<object> =>
  Promise.resolve({ kind: 'gone' }),
);
const post = vi.fn(
  (_path: string, _body: unknown, _extra?: Record<string, string>): Promise<object> =>
    Promise.resolve({ kind: 'gone' }),
);
let session: { value: string } | undefined;
let csrf: { value: string } | undefined;
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (name === '__Host-tatva_csrf' ? csrf : session),
    }),
  headers: () => Promise.resolve(new Headers()),
}));
let flags: Record<string, { state: string }> | null = {};
vi.mock('./public-api', () => ({
  publicRead: (path: string, _schema: unknown, extra?: Record<string, string>) => read(path, extra),
  publicPost: (path: string, body: unknown, _schema: unknown, extra?: Record<string, string>) =>
    post(path, body, extra),
  publicOrigin: () => 'https://tatva.test',
}));
vi.mock('./site-features', () => ({
  readAppFeatures: () => Promise.resolve(flags ? { flags } : null),
}));

const ID = '00000000-0000-4000-8000-000000000001';
const all = () =>
  Promise.all([
    loadClaims('a-b'),
    loadReviews('a-b'),
    loadProof(ID),
    loadBadges('a-b'),
    loadCardBadges([ID]),
  ]);

describe('sections behind a switch', () => {
  beforeEach(() => read.mockClear());

  it('makes no read for a section that is off, or when the switches cannot be read', async () => {
    flags = { mvx_reviews: { state: 'off' } };
    expect(await all()).toEqual([null, null, null, [], new Map()]);
    flags = null;
    expect(await all()).toEqual([null, null, null, [], new Map()]);
    expect(read).not.toHaveBeenCalled();
  });

  it('reads each section once its own switch is on', async () => {
    flags = Object.fromEntries(
      ['mvx_pro_claims', 'mvx_reviews', 'mvx_portfolio_import', 'mvx_trust_badges'].map((k) => [
        k,
        { state: 'on' },
      ]),
    );
    await all();
    expect(read.mock.calls.map(([p]) => p).sort()).toEqual([
      `/portfolio-projects/${ID}/proof`,
      '/professionals/a-b/badges',
      '/professionals/a-b/claims',
      '/professionals/a-b/reviews',
      `/professionals/badges/cards?ids=${ID}`,
    ]);
  });
});

describe("the member's own order in Ideas (PT-02 FR-1)", () => {
  beforeEach(() => read.mockClear());
  const personalise = (state: string) =>
    read.mockResolvedValueOnce({
      kind: 'ok',
      data: { flags: { mvx_feed_personalise: { state } } },
    });

  it('needs the switch and a member session', async () => {
    session = { value: 'abc' };
    personalise('on');
    expect(await memberOrderOn()).toBe(true);
    personalise('off');
    expect(await memberOrderOn()).toBe(false);
    session = undefined;
    personalise('on');
    expect(await memberOrderOn()).toBe(false);
  });

  it("reads the phone's feed as the member, and a design is the idea it stands on", async () => {
    session = { value: 'abc' };
    read.mockResolvedValueOnce({
      kind: 'ok',
      data: {
        data: [
          { kind: 'idea', idea: { id: 'a' } },
          { kind: 'design', design: { idea: { id: 'b' } } },
        ],
        next_cursor: 'n2',
      },
    });
    expect(await readMemberFeed('n1')).toEqual({
      kind: 'ok',
      data: { data: [{ id: 'a' }, { id: 'b' }], next_cursor: 'n2' },
    });
    expect(read).toHaveBeenCalledWith('/canvas/feed?limit=24&cursor=n1', {
      cookie: '__Host-tatva_member=abc',
    });
  });
});

describe('who a public page is read for (PT-10 FR-3)', () => {
  const lists = () =>
    Promise.all([
      loadProfile('a-b'),
      loadReviews('a-b'),
      loadProject(ID),
      readFeed({}),
      readRelated(ID),
      readConcepts(),
    ]);
  beforeEach(() => {
    read.mockClear();
    flags = { mvx_reviews: { state: 'on' } };
  });

  it('sends the session, and nothing else of the visitor, with the lists', async () => {
    session = { value: 'abc' };
    await lists();
    expect(read).toHaveBeenCalledTimes(6);
    for (const [, extra] of read.mock.calls)
      expect(extra).toEqual({ cookie: '__Host-tatva_member=abc' });
  });

  it('sends nothing for a guest, and never with one idea, which would count as a visit', async () => {
    session = undefined;
    await lists();
    session = { value: 'abc' };
    await readIdea(ID);
    expect(read).toHaveBeenCalledTimes(7);
    for (const [, extra] of read.mock.calls) expect(extra ?? {}).toEqual({});
  });
  it('searches as the member with this site and the CSRF pair, or else as a guest', async () => {
    const search = () => visitorPost('/studio/search', { q: 'pantry' }, StudioSearchResult);
    session = { value: 'abc' };
    csrf = undefined;
    await search();
    expect(post).toHaveBeenLastCalledWith('/studio/search', { q: 'pantry' }, undefined);
    csrf = { value: 'pair' };
    await search();
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenLastCalledWith(
      '/studio/search',
      { q: 'pantry' },
      {
        cookie: '__Host-tatva_member=abc; __Host-tatva_csrf=pair',
        'x-tatva-csrf': 'pair',
        origin: 'https://tatva.test',
      },
    );
    // A refused session never costs the visitor the search.
    post.mockResolvedValueOnce({ kind: 'failed', status: 403 });
    await search();
    expect(post).toHaveBeenCalledTimes(4);
    expect(post).toHaveBeenLastCalledWith('/studio/search', { q: 'pantry' }, undefined);
  });
});
