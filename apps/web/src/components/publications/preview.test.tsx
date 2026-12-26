import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PUBLICATION_COPY as C } from './publication-copy';

/**
 * PT-08 FR-6: the card WhatsApp and others draw from a published page: the title, the display name and,
 * for a Tatva AI concept, its picture and label. A page that is not live gives nothing away.
 */
const publicRead = vi.fn();
vi.mock('@/lib/public-api', () => ({
  publicRead: (...args: unknown[]) => publicRead(...args) as unknown,
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
const { default: Page, generateMetadata } = await import('@/app/site/p/[id]/page');

const id = '00000000-0000-4000-8000-00000000a801';
const at = (value = id) => ({ params: Promise.resolve({ id: value }) });
const concept = {
  id,
  kind: 'ai_concept',
  title: 'Warm living room',
  display_name: 'Asha K.',
  published_at: '2026-12-27T06:00:00.000Z',
  items: [
    {
      kind: 'picture',
      label: 'Made with Tatva AI',
      url: 'https://img.test/a.jpg',
      width: 4,
      height: 3,
    },
  ],
};
beforeEach(() => publicRead.mockReset());

describe('the preview card of a published page', () => {
  it('a concept: title, picture, label and display name, and never indexed', async () => {
    publicRead.mockResolvedValue({ kind: 'ok', data: concept });
    const meta = await generateMetadata(at());
    expect(meta.openGraph).toMatchObject({
      title: 'Warm living room',
      description: 'Made with Tatva AI. Published by Asha K. on Tatva.',
      images: [{ url: 'https://img.test/a.jpg', alt: 'Warm living room. Made with Tatva AI' }],
    });
    expect(meta.robots).toEqual({ index: false, follow: false });
    expect(renderToStaticMarkup((await Page(at())) as ReactElement)).toContain(
      'Made with Tatva AI',
    );
  });

  it('a board: no picture and no label it does not have', async () => {
    publicRead.mockResolvedValue({
      kind: 'ok',
      data: { ...concept, kind: 'board', items: [{ kind: 'note', text: 'Keep it calm' }] },
    });
    const meta = await generateMetadata(at());
    expect(meta.openGraph).toMatchObject({
      description: 'Published by Asha K. on Tatva.',
      images: [],
    });
    expect(JSON.stringify(meta)).not.toContain('Keep it calm');
  });

  it('withdrawn, unknown or not an id: one neutral card and the not found page', async () => {
    publicRead.mockResolvedValue({ kind: 'gone' });
    const gone = await generateMetadata(at());
    expect(gone).toEqual(await generateMetadata(at('nothing')));
    expect(gone.title).toEqual({ absolute: `${C.page_title} | Tatva` });
    expect(gone.openGraph).toBeUndefined();
    await expect(Page(at())).rejects.toThrow('NOT_FOUND');
  });
});
