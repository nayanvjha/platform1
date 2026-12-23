import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadBadges, loadCardBadges, loadClaims, loadProof, loadReviews } from './public-pages';

const read = vi.fn((_path: string) => Promise.resolve({ kind: 'gone' as const }));
let flags: Record<string, { state: string }> | null = {};
vi.mock('./public-api', () => ({ publicRead: (path: string) => read(path) }));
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
