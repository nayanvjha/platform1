// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteFeaturesFrom } from '@/lib/site-features';
import { drawPlan } from './photo-search';
import { PhotoSearch } from './PhotoSearch';

/** PT-07 "Find this look" on the website: who sees it, the keyboard crop, what is sent, the states. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const memberFetch = vi.fn();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (...a: unknown[]) => memberFetch(...a) as unknown,
}));
const preparePhoto = vi.fn().mockResolvedValue('c21hbGw=');
vi.mock('./photo-search', async (original) => ({
  ...(await original<object>()),
  preparePhoto: (...a: unknown[]) => preparePhoto(...a) as unknown,
}));
vi.mock('@/components/ideas/SaveIdea', () => ({
  SaveIdea: (p: { ideaId: string; libraryDesign?: boolean }) => (
    <button type="button" data-library={String(p.libraryDesign)}>
      Save {p.ideaId}
    </button>
  ),
}));

const hit = (id: string, title: string, material: string | null) => ({
  rank: 1,
  design: {
    id,
    title,
    label: 'licensed',
    room: 'living',
    source_name: 'Studio Lime',
    attribution: { text: 'Photo credit', url: null },
    image: { display: '/d.jpg', w400: null, alt: title },
  },
  colours: [],
  materials: material ? [{ slug: material.toLowerCase(), name: material }] : [],
});
const results = (data: unknown[]) => ({ ok: true, data: { data } });

let root: Root;
let box: HTMLDivElement;
const flush = () =>
  act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
const text = () => box.textContent ?? '';
const button = (name: string) =>
  [...box.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  )!;
const click = async (name: string) => {
  act(() => button(name).click());
  await flush();
};
const pick = async (file: File) => {
  const input = box.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  act(() => void input.dispatchEvent(new Event('change', { bubbles: true })));
  await flush();
};
const mount = async (
  status: unknown = { ok: true, data: { available: true } },
  findPros?: boolean,
) => {
  memberFetch.mockResolvedValueOnce(status);
  act(() =>
    root.render(<PhotoSearch save findPros={findPros} roomNames={{ living: 'Living room' }} />),
  );
  await flush();
};
const jpeg = () => new File(['x'], 'room.jpg', { type: 'image/jpeg' });

beforeEach(() => {
  memberFetch.mockReset();
  preparePhoto.mockClear();
  URL.createObjectURL = () => 'blob:photo';
  URL.revokeObjectURL = () => undefined;
  box = document.createElement('div');
  document.body.append(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
});

describe('the website photo search', () => {
  it('is offered only with the switch on and web sign-in', () => {
    const flags = { flags: { mvx_visual_search: { state: 'on', missing: [] } } } as never;
    expect(siteFeaturesFrom(flags, { WEB_MEMBER_SIGNIN: 'on' }).photoSearch).toBe(true);
    expect(siteFeaturesFrom(flags, {}).photoSearch).toBeUndefined();
    expect(siteFeaturesFrom(null, { WEB_MEMBER_SIGNIN: 'on' }).photoSearch).toBeUndefined();
  });

  it('draws nothing for a member the server does not open it to (FR-9)', async () => {
    await mount({ ok: false, status: 404, code: 'NOT_FOUND', details: {} });
    expect(box.innerHTML).toBe('');
  });

  it('draws the photo small: at most 512 px, cut to the area', () => {
    expect(drawPlan(4000, 3000, null)).toMatchObject({ sx: 0, sw: 4000, dw: 512, dh: 384 });
    expect(drawPlan(4000, 3000, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 })).toMatchObject({
      sx: 2000,
      sy: 1500,
      sw: 2000,
      dw: 512,
    });
    expect(drawPlan(200, 100, null)).toMatchObject({ dw: 200, dh: 100 });
  });

  it('a new photo drops the answer still on its way for the old one', async () => {
    await mount();
    await pick(jpeg());
    let answer: (v: unknown) => void = () => undefined;
    memberFetch.mockReturnValueOnce(new Promise((r) => (answer = r)));
    await click('Search');
    await pick(jpeg());
    answer(results([hit('a', 'Teak corner', 'Teak')]));
    await flush();
    expect(text()).not.toContain('Teak corner');
  });

  it('leads from each result to professionals, only while that is on (FR-6)', async () => {
    const links = () =>
      [...box.querySelectorAll('a')].filter((a) => a.textContent?.startsWith('Find professionals'));
    for (const on of [true, false]) {
      await mount(undefined, on);
      await pick(jpeg());
      memberFetch.mockResolvedValueOnce(results([hit('a', 'Teak corner', 'Teak')]));
      await click('Search');
      expect(text()).toContain('Teak corner');
      expect(links().map((a) => a.getAttribute('href'))).toEqual(
        on ? ['/professionals/look?design=a'] : [],
      );
      act(() => root.render(null));
    }
  });

  it('refuses a file that is not a photo', async () => {
    await mount();
    await pick(new File(['x'], 'a.gif', { type: 'image/gif' }));
    expect(text()).toContain('Choose a JPEG, PNG or WebP photo');
  });

  it('crops by keyboard, sends the small copy, and narrows by a chip without sending again', async () => {
    await mount();
    await pick(jpeg());
    act(() => {
      button('Bottom right corner of the area').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
      );
    });
    memberFetch.mockResolvedValueOnce(
      results([hit('a', 'Teak corner', 'Teak'), hit('b', 'Lime wall', null)]),
    );
    await click('Search');
    expect(preparePhoto.mock.calls[0]![1]).toEqual({ x: 0.1, y: 0.1, w: 0.75, h: 0.8 });
    expect(memberFetch.mock.calls[1]![2]).toEqual({
      method: 'POST',
      body: { mime: 'image/jpeg', image_base64: 'c21hbGw=' },
    });
    expect(text()).toContain('Looks similar to your photo');
    expect(text()).toContain('2 ideas that look similar');
    expect(button('Save a').dataset.library).toBe('true');
    await click('Teak');
    expect(text()).not.toContain('Lime wall');
    expect(memberFetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{ status: 503, details: { reason: 'index_not_ready' } }, 'still growing for this room'],
    [{ status: 429, details: {} }, 'Try again in a minute'],
    [{ status: 0, details: {} }, 'You are offline'],
    [{ status: 500, details: {} }, 'Your photo is still here'],
  ])('says why a search did not work', async (res, words) => {
    await mount();
    await pick(jpeg());
    memberFetch.mockResolvedValueOnce({ ok: false, code: 'X', ...res });
    await click('Use whole photo');
    expect(text()).toContain(words);
    expect(box.querySelector('img')).not.toBeNull();
  });
});
