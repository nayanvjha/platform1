// @vitest-environment jsdom
import type { ReactElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_PROFILE } from '@/components/public/samples';
import { SHARE_IDEA_COPY as W, ShareIdea } from './ShareIdea';

/** PT-03 FR-4 on the web: the idea page's chips, maker card and Share. TEST FIXTURES only. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const loadProfile = vi.fn();
const loadReviews = vi.fn();
const ID = '00000000-0000-4000-8000-000000000001';
const PROJECT = '00000000-0000-4000-8000-000000000101';
const idea = {
  id: ID,
  project_id: PROJECT,
  project_title: 'Warm kitchen',
  professional: { id: 'p', slug: 'sample-studio', display_name: 'Sample Studio', verified: true },
  category: { slug: 'interior-designers', name: 'Interior designers' },
  image: { display: '/i', w800: null, alt: 'Kitchen by Sample Studio', width: 4, height: 3 },
  room_type: 'kitchen',
  styles: [{ slug: 'warm-modern', name: 'Warm modern' }],
  caption: null,
  is_sample: false,
  place: 'Sector 56',
  source: { kind: 'project', label: 'Photo by the professional' },
  colours: [],
};
vi.mock('@/lib/web-ideas', async (real) => ({
  ...(await real<object>()),
  ideasOn: () => Promise.resolve(true),
  readIdea: () => Promise.resolve({ kind: 'ok', data: idea }),
  readRelated: () => Promise.resolve({ kind: 'ok', data: { data: [], next_cursor: null } }),
}));
vi.mock('@/lib/site-features', () => ({
  siteFeatures: () => Promise.resolve({}),
  readAppFeatures: () => Promise.resolve({ flags: {} }),
}));
vi.mock('@/lib/signed-in', () => ({ signedIn: () => Promise.resolve(false) }));
vi.mock('@/lib/public-pages', () => ({
  loadProfile: (slug: string) => loadProfile(slug) as unknown,
  loadReviews: (slug: string) => loadReviews(slug) as unknown,
}));
vi.mock('next/navigation', () => ({ notFound: vi.fn(), useRouter: () => ({}) }));
const { default: IdeaPage } = await import('@/app/site/ideas/[id]/page');

const page = async () => {
  const box = document.createElement('div');
  box.innerHTML = renderToStaticMarkup(
    (await IdeaPage({ params: Promise.resolve({ id: ID }) })) as ReactElement,
  );
  return box;
};
const reviews = (review_count: number, rating_avg: number | null) => ({
  summary: { review_count, rating_avg, distribution: {}, answer_counts: {} },
});

beforeEach(() => {
  loadProfile.mockReset().mockResolvedValue({
    kind: 'ok',
    data: { ...SAMPLE_PROFILE, first_reply_median_s: 2 * 3600 },
  });
  loadReviews.mockReset().mockResolvedValue(reviews(12, 4.6));
});

describe('the web idea page', () => {
  it('names the room and the styles as chips', async () => {
    const chips = (await page()).querySelector('ul[aria-label="Room and style"]')!;
    expect([...chips.children].map((c) => c.textContent)).toEqual(['Kitchen', 'Warm modern']);
  });

  it('shows who made it: trade, areas, checks, rating with its count and reply time', async () => {
    const card = (await page()).querySelector('[data-testid="idea-maker"]')!;
    expect(card.querySelector('h2')!.textContent).toBe('Sample Studio');
    expect(card.textContent).toContain('Sample Studio Interiors, Interior Designer');
    expect(card.textContent).toContain('Works in DLF Phase 2, Sector 56');
    expect(card.textContent).toContain('4.6 (12 reviews)');
    expect(card.textContent).toContain('2 hours');
    expect(card.querySelector('a')!.getAttribute('href')).toBe('/professionals/sample-studio');
  });

  it('says New on Tatva below 3 reviews and nothing about ratings while reviews are off', async () => {
    loadReviews.mockResolvedValue(reviews(2, null));
    expect((await page()).textContent).toContain('New on Tatva');
    loadReviews.mockResolvedValue(null);
    expect((await page()).textContent).not.toMatch(/New on Tatva|reviews/);
  });

  it('a profile that cannot be read still names the maker and links to them', async () => {
    loadProfile.mockResolvedValue({ kind: 'failed', status: 500 });
    const card = (await page()).querySelector('[data-testid="idea-maker"]')!;
    expect(card.textContent).toContain('Sample Studio');
    expect(card.textContent).toContain('Interior designers');
    expect(card.textContent).not.toMatch(/Works in|Verified|null|undefined/);
  });

  it('shares the public project page with the source of the picture in the words', async () => {
    const wa = (await page()).querySelector('a[href^="https://wa.me/"]')!;
    const text = new URL(wa.getAttribute('href')!).searchParams.get('text')!;
    expect(text).toContain('Warm kitchen (Photo by the professional) on Tatva');
    expect(text).toContain(`/professionals/sample-studio/work/${PROJECT}`);
  });
});

describe('Share', () => {
  const press = async (nav: object) => {
    vi.stubGlobal('navigator', nav);
    const box = document.createElement('div');
    const root = createRoot(box);
    act(() => root.render(<ShareIdea words="Warm kitchen on Tatva" url="https://t.test/x" />));
    await act(async () => {
      box.querySelector('button')!.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    const said = box.querySelector('[role=status]')!.textContent;
    act(() => root.unmount());
    vi.unstubAllGlobals();
    return said;
  };

  it("opens the browser's own menu, and closing it says nothing", async () => {
    const share = vi.fn(() => Promise.reject(new DOMException('closed', 'AbortError')));
    expect(await press({ share })).toBe('');
    expect(share).toHaveBeenCalledWith({
      title: 'Warm kitchen on Tatva',
      text: 'Warm kitchen on Tatva',
      url: 'https://t.test/x',
    });
  });

  it('copies the link where there is no menu, and shows it when copying is refused', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    expect(await press({ clipboard: { writeText } })).toBe(W.copied);
    expect(writeText).toHaveBeenCalledWith('https://t.test/x');
    expect(await press({ clipboard: { writeText: () => Promise.reject(new Error('no')) } })).toBe(
      W.copyFailed('https://t.test/x'),
    );
    expect(await press({})).toBe(W.copyFailed('https://t.test/x'));
  });
});
