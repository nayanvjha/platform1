import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Page, { metadata } from '@/app/site/shared/board/[token]/page';
import { isNeverIndexed } from '@/proxy';
import { BOARD_INVITE_COPY } from './share-copy';

const features = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@/lib/site-features', () => ({ readAppFeatures: features.read }));
const api = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@/lib/public-api', () => ({ publicRead: api.read }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not found');
  },
}));

const TOKEN = 'abcDEF123_-abcDEF123_-abcDEF123';
const open = (token = TOKEN) => Page({ params: Promise.resolve({ token }) });
const turned = (state: string) =>
  features.read.mockResolvedValue({ flags: { mvx_board_collab: { state } } });
beforeEach(() => {
  api.read.mockReset();
  turned('on');
});

describe('a board invite link on the web (PT-05)', () => {
  it('opens the same link in the app, and is never listed or sent on', async () => {
    const html = renderToStaticMarkup(await open());
    expect(html).toContain(`href="tatva://boards/join/${TOKEN}"`);
    expect(html).toContain(BOARD_INVITE_COPY.title);
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.referrer).toBe('no-referrer');
    expect(isNeverIndexed(`/shared/board/${TOKEN}`)).toBe(true);
  });

  it('is not found while boards are not shared, or for a token of the wrong shape', async () => {
    await expect(open('javascript:alert(1)')).rejects.toThrow('not found');
    turned('off');
    await expect(open()).rejects.toThrow('not found');
    features.read.mockResolvedValue(null);
    await expect(open()).rejects.toThrow('not found');
  });
});

describe('a board opened from its link (PT-05 FR-6)', () => {
  const item = {
    kind: 'words',
    title: null,
    by: null,
    image: null,
    label: null,
    credit: null,
    note: null,
    colour: null,
  };
  const image = { url: '/p/one.webp', width: 800, height: 600, alt: 'Pale living room' };
  const board = {
    name: 'Our flat',
    expires_at: '2027-01-05T20:00:00.000Z',
    items: [
      {
        ...item,
        kind: 'picture',
        title: 'Pale living room',
        by: 'A photographer',
        image,
        label: 'made_with_ai',
        credit: { text: 'Photo by A photographer', url: 'https://example.org/photo' },
      },
      { ...item, kind: 'note', note: 'Warm <b>lamp</b>' },
      { ...item, kind: 'colour', title: 'Sand', colour: '#d8c7a8' },
      { ...item, title: 'A private Tatva AI design' },
    ],
  };
  beforeEach(() =>
    features.read.mockResolvedValue({
      flags: { mvx_board_collab: { state: 'on' }, mvx_board_link_view: { state: 'on' } },
    }),
  );

  it('shows the board with every label and credit, and the way into the app', async () => {
    api.read.mockResolvedValue({ kind: 'ok', data: board });
    const html = renderToStaticMarkup(await open());
    expect(api.read.mock.calls[0]![0]).toBe(`/shared/board/${TOKEN}`);
    for (const words of [
      'Our flat',
      'until 6 January 2027',
      'Made with Tatva AI',
      'By A photographer',
      'Photo by A photographer',
      'Sand',
      'A private Tatva AI design',
      `tatva://boards/join/${TOKEN}`,
    ])
      expect(html).toContain(words);
    expect(html).toContain('alt="Pale living room"');
    expect(html).toContain('Warm &lt;b&gt;lamp&lt;/b&gt;');
  });

  it('is not found once the link ended; a fault or a busy server is not "gone"', async () => {
    api.read.mockResolvedValue({ kind: 'gone' });
    await expect(open()).rejects.toThrow('not found');
    api.read.mockResolvedValue({ kind: 'failed', status: 429 });
    await expect(open()).rejects.toThrow('shared board 429');
  });

  it('reads nothing while the board view is off', async () => {
    turned('on');
    expect(renderToStaticMarkup(await open())).toContain('data-testid="board-invite"');
    expect(api.read).not.toHaveBeenCalled();
  });
});
