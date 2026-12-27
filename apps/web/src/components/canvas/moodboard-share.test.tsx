// @vitest-environment jsdom
import { scene } from '@tatva/core';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';

/** MB-09 on the web: the link dialog, and the page a link opens. Every id and name is a TEST FIXTURE. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const client = vi.hoisted(() => ({
  listShares: vi.fn(),
  createShare: vi.fn(),
  revokeShare: vi.fn(),
}));
vi.mock('./canvas-client', async (real) => ({ ...(await real<object>()), ...client }));
const site = vi.hoisted(() => ({ read: vi.fn(), on: true }));
vi.mock('@/lib/public-api', () => ({ publicRead: site.read }));
vi.mock('@/lib/site-features', () => ({
  readAppFeatures: () =>
    Promise.resolve({ flags: { mvx_moodboard_share: { state: site.on ? 'on' : 'off' } } }),
}));
vi.mock('./SharedCanvasComments', () => ({ SharedCanvasComments: () => 'COMMENTS HERE' }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  usePathname: () => '/shared/canvas/t',
  useRouter: () => ({ push: vi.fn() }),
}));
const { ShareDialog } = await import('./ShareDialog');
const { default: SharedPage } = await import('@/app/site/shared/canvas/[token]/page');
const { default: Gone } = await import('@/app/site/shared/canvas/[token]/not-found');

let root: Root;
let box: HTMLElement;
beforeEach(() => {
  box = document.createElement('div');
  document.body.append(box);
  root = createRoot(box);
  client.listShares.mockResolvedValue({ ok: true, data: { data: [] } });
  client.createShare.mockResolvedValue({ ok: true, data: { token: 't' } });
  site.on = true;
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.clearAllMocks();
});
const show = (ui: ReactElement) =>
  act(async () => {
    root.render(ui);
    await Promise.resolve();
  });
const press = (words: string) =>
  act(async () => {
    [...box.querySelectorAll('button')].find((b) => b.textContent?.trim() === words)!.click();
    await Promise.resolve();
  });

describe('the link dialog', () => {
  it('with the switch on: days, and own photos left out unless ticked', async () => {
    await show(<ShareDialog docId="d" projectId={null} share ownPhotos={2} onClose={() => {}} />);
    expect(box.textContent).toContain('Your 2 photos are left out of the link.');
    expect(await seriousViolations(box)).toEqual([]);
    await press('Make a link');
    expect(client.createShare).toHaveBeenCalledWith('d', 'viewer', {
      expires_in_days: 30,
      include_photos: false,
    });
    act(() => box.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
    await press('Make a link');
    expect(client.createShare).toHaveBeenLastCalledWith('d', 'viewer', {
      expires_in_days: 30,
      include_photos: true,
    });
  });
  it('with it off: as before', async () => {
    await show(<ShareDialog docId="d" projectId={null} ownPhotos={2} onClose={() => {}} />);
    expect(box.querySelector('[data-testid=share-options]')).toBeNull();
    await press('Make a link');
    expect(client.createShare).toHaveBeenCalledWith('d', 'viewer', {});
  });
});

describe('the page a link opens', () => {
  const el = (id: string, props: object) => ({
    id,
    type: 'swatch',
    parent_id: null,
    z: 1,
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    rotation: 0,
    locked: false,
    version: 1,
    file_id: null,
    props,
  });
  const token = 'a'.repeat(43);
  const page = async (o: object, search = {}) => {
    site.read.mockResolvedValue({
      kind: 'ok',
      data: { title: 'Living room', role: 'viewer', threads: null, elements: [], ...o },
    });
    return renderToStaticMarkup(
      await SharedPage({
        params: Promise.resolve({ token }),
        searchParams: Promise.resolve(search),
      }),
    );
  };
  it('says so when anything on it is from Tatva AI, a suggestion too', async () => {
    const plain = el('1', { hex: '#aabbcc', name: 'Sage' });
    expect(await page({ elements: [plain] })).not.toContain(scene.TATVA_AI_LABEL);
    const said = await page({
      elements: [plain, el('2', { hex: '#aabbcc', suggested: 'tatva_ai' })],
    });
    expect(said).toContain(scene.TATVA_AI_LABEL);
    expect(said).toContain('data-honesty-kind="ai_concept"');
  });
  it('presenting shows no comments', async () => {
    const o = { role: 'commenter', threads: [], elements: [el('1', { hex: '#aabbcc' })] };
    expect(await page(o)).toContain('COMMENTS HERE');
    expect(await page(o, { present: '1' })).not.toContain('COMMENTS HERE');
  });
  it('a stopped link is not found, and the words say it is no longer shared', async () => {
    site.read.mockResolvedValue({ kind: 'gone' });
    await expect(SharedPage({ params: Promise.resolve({ token }) })).rejects.toThrow('NOT_FOUND');
    expect(renderToStaticMarkup(<Gone />)).toContain('This moodboard is no longer shared');
  });
});
