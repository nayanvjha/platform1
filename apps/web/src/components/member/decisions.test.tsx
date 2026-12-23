// @vitest-environment jsdom
import type { MemberRemoval } from '@tatva/contracts';
import { DECISIONS } from '@tatva/core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** PT-10 part 3 on the web: decisions about my content. Every word is a TEST FIXTURE. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
type Reply = { ok: boolean; status: number; data?: unknown; code?: string };
type Init = { method?: string; body?: unknown };
const memberFetch = vi.fn<(path: string, schema: unknown, init?: Init) => Promise<Reply>>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: Init) => memberFetch(path, schema, init),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/account/decisions',
}));
const { DecisionsPage } = await import('./DecisionsPage');

const ID = '00000000-0000-4000-8000-000000000001';
const item = (over: Partial<MemberRemoval> = {}): MemberRemoval => ({
  id: ID,
  content: 'photo',
  title: 'TEST Kitchen',
  reason: 'We removed it after a complaint about who owns it.',
  decided_at: '2026-12-20T20:00:00.000Z',
  can_appeal: true,
  appeal: null,
  ...over,
});
let list: Reply;
let onAppeal: Reply;
let root: Root;
let host: HTMLElement;
const settle = () => new Promise<void>((r) => setTimeout(r, 0));
const show = () =>
  act(() => {
    root.render(<DecisionsPage />);
    return settle();
  });
const press = (name: string) =>
  act(() => {
    [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith(name))!.click();
    return settle();
  });
const type = (words: string) =>
  act(() => {
    const box = document.querySelector('textarea')!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, words);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });

beforeEach(() => {
  list = { ok: true, status: 200, data: { data: [item()] } };
  onAppeal = { ok: true, status: 201, data: {} };
  memberFetch
    .mockReset()
    .mockImplementation((_p, _s, init) =>
      Promise.resolve(init?.method === 'POST' ? onAppeal : list),
    );
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('decisions about my content', () => {
  it('says what, why and when (India time), and sends one appeal', async () => {
    await show();
    expect(host.textContent).toContain('Your photo in TEST Kitchen');
    expect(host.textContent).toContain('a complaint about who owns it');
    expect(host.textContent).toContain('Decided on 21 Dec 2026');
    await press(DECISIONS.ask);
    await press(DECISIONS.send);
    expect(document.querySelector('[role="alert"]')!.textContent).toBe(DECISIONS.needWords);
    type(' TEST it is mine ');
    list = {
      ok: true,
      status: 200,
      data: {
        data: [
          item({
            can_appeal: false,
            appeal: {
              state: 'requested',
              requested_at: '2026-12-21T10:00:00.000Z',
              decided_at: null,
            },
          }),
        ],
      },
    };
    await press(DECISIONS.send);
    const post = memberFetch.mock.calls.find((c) => c[2]?.method === 'POST')!;
    expect(post[0]).toBe(`/me/removals/${ID}/appeal`);
    expect(post[2]!.body).toEqual({ reason: 'TEST it is mine' });
    expect(host.querySelector('[role="status"]')!.textContent).toBe(DECISIONS.sent);
    expect(host.textContent).toContain(DECISIONS.state.requested);
  });

  it('keeps the words and says why when it is refused', async () => {
    onAppeal = { ok: false, status: 409, code: 'APPEAL_NOT_POSSIBLE' };
    await show();
    await press(DECISIONS.ask);
    type('TEST words');
    await press(DECISIONS.send);
    expect(document.querySelector('[role="alert"]')!.textContent).toBe(DECISIONS.notPossible);
    expect(document.querySelector('textarea')!.value).toBe('TEST words');
  });

  it('has empty and failed states', async () => {
    list = { ok: false, status: 500, code: 'INTERNAL' };
    await show();
    expect(host.textContent).toContain(DECISIONS.failed);
    list = { ok: true, status: 200, data: { data: [] } };
    await press(DECISIONS.retry);
    expect(host.textContent).toContain(DECISIONS.empty);
  });
});
