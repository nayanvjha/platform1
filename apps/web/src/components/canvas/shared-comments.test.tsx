// @vitest-environment jsdom
import type { CanvasElement, CanvasThread } from '@tatva/contracts';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';
import { commentSpots } from './comment-spots';

/** MB-07 FR-2 on a comment link: what a comment is about, and Report. Every name is a TEST FIXTURE. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const api = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('@/lib/member-api', async (real) => ({
  ...(await real<object>()),
  memberFetch: api.send,
}));
vi.mock('@/components/community/community-client', async (real) => ({
  ...(await real<object>()),
  hasSession: () => true,
  moderationV2On: () => Promise.resolve(false),
}));
vi.mock('./canvas-client', async (real) => ({
  ...(await real<object>()),
  listPeople: () => Promise.resolve({ ok: true, data: { data: [] } }),
  markThreadsRead: () => Promise.resolve({ ok: true }),
}));
const { SharedCanvasComments } = await import('./SharedCanvasComments');
const { CommentsPanel } = await import('./CommentsPanel');

const token = 't'.repeat(43);
const sofa = '11111111-1111-4111-8111-111111111111';
const el = (id: string, o: Partial<CanvasElement>): CanvasElement =>
  ({
    id,
    type: 'product',
    parent_id: null,
    z: 1,
    x: 0,
    y: 0,
    w: 100,
    h: 50,
    rotation: 0,
    locked: false,
    version: 1,
    file_id: null,
    props: {},
    ...o,
  }) as CanvasElement;
const thread = (o: Partial<CanvasThread> = {}): CanvasThread => ({
  id: '22222222-2222-4222-8222-222222222222',
  anchor_kind: 'element',
  element_id: sofa,
  orphaned: false,
  x: 0,
  y: 0,
  made_on_version: 1,
  resolved_at: null,
  created_at: '2026-12-20T10:00:00Z',
  last_activity_at: '2026-12-20T10:00:00Z',
  unread: false,
  comments: [
    {
      id: '33333333-3333-4333-8333-333333333333',
      author_name: 'Meera',
      mine: false,
      body: 'Too pale',
      mentions: [],
      created_at: '2026-12-20T10:00:00Z',
      edited_at: null,
    },
  ],
  ...o,
});
const rect = { x: 0, y: 0, w: 200, h: 100 };
const spots = commentSpots([el(sofa, { props: { name: 'Sofa' } as CanvasElement['props'] })], rect);

let root: Root;
let box: HTMLElement;
beforeEach(() => {
  box = document.createElement('div');
  document.body.append(box);
  root = createRoot(box);
  api.send.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
});
const show = (ui: ReactElement) => act(() => root.render(ui));
const page = (threads: CanvasThread[] = []) =>
  show(
    <SharedCanvasComments token={token} threads={threads} spots={spots} rect={rect}>
      <div role="img" aria-label="The moodboard Living room" />
    </SharedCanvasComments>,
  );
const button = (words: string) =>
  [...document.querySelectorAll('button')].find(
    (b) => b.getAttribute('aria-label') === words || b.textContent?.trim().startsWith(words),
  )!;
/** The report sheet's own Close; the panel behind it has one too. */
const closeSheet = () =>
  [...document.querySelectorAll('[role="dialog"] button, dialog button')].find((b) =>
    /^Close/.test(b.getAttribute('aria-label') ?? b.textContent ?? ''),
  )!;
const press = (b: Element, at: object = {}) =>
  act(async () => {
    b.dispatchEvent(new MouseEvent('click', { bubbles: true, ...at }));
    await Promise.resolve();
  });
const write = (words: string) =>
  act(() => {
    const t = box.querySelector('textarea')!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(t, words);
    t.dispatchEvent(new Event('input', { bubbles: true }));
  });
const sentBody = () => (api.send.mock.calls[0]![2] as { body: Record<string, unknown> }).body;

describe('what a comment can be about', () => {
  it('places each item over the drawing, in a frame too, and leaves lines and frames out', () => {
    const frame = el('f', { type: 'frame', x: 50, y: 20, w: 100, h: 60 });
    const inside = el('i', { type: 'image', parent_id: 'f', x: 10, y: 10, w: 50, h: 25, z: 2 });
    const line = el('l', { type: 'line' });
    expect(commentSpots([inside, frame, line], rect)).toEqual([
      { id: 'i', name: 'Picture', left: 30, top: 30, width: 25, height: 25, rotation: 0 },
    ]);
  });
});

describe('a comment on a shared link', () => {
  it('a press on an item makes the comment about it', async () => {
    page();
    await press(button('Comment on Sofa'));
    expect(button('Comment on Sofa').getAttribute('aria-pressed')).toBe('true');
    expect(box.querySelector('[data-testid="comment-about"]')!.textContent).toContain('On Sofa');
    expect(document.activeElement?.tagName).toBe('TEXTAREA');
    write('Too pale');
    api.send.mockResolvedValue({ ok: true, status: 201, data: thread() });
    await press(button('Post'));
    expect(api.send.mock.calls[0]![0]).toBe(`/shared/canvas/${token}/threads`);
    expect(sentBody()).toEqual({
      anchor: { kind: 'element', element_id: sofa },
      body: 'Too pale',
    });
    expect(box.querySelector('ol')!.textContent).toContain('On Sofa');
    // The next one is about the whole moodboard again.
    expect(box.querySelector('[data-testid="comment-about"]')).toBeNull();
  });

  it('a press beside an item is about that spot; the choice can be taken back', async () => {
    page();
    const ground = box.querySelector('[data-testid="comment-page"]')!;
    ground.getBoundingClientRect = () =>
      ({ left: 10, top: 10, width: 400, height: 200 }) as DOMRect;
    await press(ground, { clientX: 310, clientY: 110 });
    expect(box.textContent).toContain('On this spot');
    write('Leave this empty');
    api.send.mockResolvedValue({ ok: false, status: 500 });
    await press(button('Post'));
    expect(sentBody().anchor).toEqual({ kind: 'point', x: 150, y: 50 });
    expect(box.querySelector('textarea')!.value).toBe('Leave this empty');
    api.send.mockClear();
    await press(button('Comment on the whole moodboard'));
    await press(button('Post'));
    expect(sentBody().anchor).toEqual({ kind: 'point', x: 0, y: 0 });
  });

  it("someone else's comment can be reported with the link it was read on, and then leaves", async () => {
    const mine = thread({
      id: '44444444-4444-4444-8444-444444444444',
      element_id: null,
      anchor_kind: 'point',
    });
    mine.comments = [
      {
        ...mine.comments[0]!,
        id: '55555555-5555-4555-8555-555555555555',
        mine: true,
        body: 'Mine',
      },
    ];
    page([thread(), mine]);
    expect(
      [...box.querySelectorAll('button')].filter((b) => /Report/.test(b.textContent!)),
    ).toHaveLength(1);
    expect(await seriousViolations(box)).toEqual([]);
    await press(button('Report'));
    await press(document.querySelector('input[type="radio"]')!);
    api.send.mockResolvedValue({ ok: true, status: 201, data: {} });
    await act(async () => {
      document
        .querySelector('[role="dialog"] form, dialog form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(api.send.mock.calls[0]![0]).toBe('/reports');
    expect(sentBody()).toMatchObject({
      target_type: 'canvas_comment',
      target_id: '33333333-3333-4333-8333-333333333333',
      share_token: token,
    });
    await press(closeSheet());
    expect(box.textContent).not.toContain('Too pale');
    expect(box.textContent).toContain('Mine');
  });
});

describe('the comments of a moodboard in the editor', () => {
  it("someone else's comment is reported by its id, and the list is read again", async () => {
    const changed = vi.fn();
    show(
      <CommentsPanel
        docId="66666666-6666-4666-8666-666666666666"
        threads={[thread()]}
        canComment
        isOwner={false}
        pending={null}
        focus={null}
        onChanged={changed}
        onClose={() => undefined}
      />,
    );
    await press(button('Report'));
    await press(document.querySelector('input[type="radio"]')!);
    api.send.mockResolvedValue({ ok: true, status: 201, data: {} });
    await act(async () => {
      document
        .querySelector('[role="dialog"] form, dialog form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(sentBody()).toMatchObject({
      target_type: 'canvas_comment',
      target_id: '33333333-3333-4333-8333-333333333333',
    });
    expect(sentBody()).not.toHaveProperty('share_token');
    await press(closeSheet());
    expect(changed).toHaveBeenCalled();
  });
});
