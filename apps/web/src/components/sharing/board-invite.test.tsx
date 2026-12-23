import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Page, { metadata } from '@/app/site/shared/board/[token]/page';
import { isNeverIndexed } from '@/proxy';
import { BOARD_INVITE_COPY } from './share-copy';

const features = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@/lib/site-features', () => ({ readAppFeatures: features.read }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not found');
  },
}));

const TOKEN = 'abcDEF123_-abcDEF123_-abcDEF123';
const open = (token = TOKEN) => Page({ params: Promise.resolve({ token }) });
const turned = (state: string) =>
  features.read.mockResolvedValue({ flags: { mvx_board_collab: { state } } });
beforeEach(() => turned('on'));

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
