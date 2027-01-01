// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AddToShortlist } from './AddToShortlist';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** HZ-08: add from a card, with Undo. TEST FIXTURES only. */
const PRO = '00000000-0000-4000-8000-000000000a01';
let host: HTMLDivElement;
let root: Root;
let sent: string[];
let answer: () => Response;

beforeEach(() => {
  sent = [];
  answer = () => new Response(null, { status: 204 });
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (method === 'GET')
      return Promise.resolve(
        new Response(JSON.stringify({ data: [] }), {
          headers: { 'content-type': 'application/json' },
        }),
      );
    sent.push(`${method} ${url.replace('/api/v1', '')}`);
    return Promise.resolve(answer());
  });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<AddToShortlist professionalId={PRO} name="TEST Studio" />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const press = () =>
  act(async () => {
    host.querySelector('button')!.click();
    await new Promise((r) => setTimeout(r, 10));
  });

it('keeps the professional in saved when there is no home project, and Undo takes them off', async () => {
  await press();
  expect(sent).toEqual([`PUT /me/saved-professionals/${PRO}`]);
  expect(host.querySelector('[role="status"]')!.textContent).toContain('Saved.');
  expect(host.querySelector('a')!.getAttribute('href')).toBe('/professionals/shortlist');
  expect(host.querySelector('button')!.getAttribute('aria-label')).toBe('Undo adding TEST Studio');
  await press();
  expect(sent[1]).toBe(`DELETE /me/saved-professionals/${PRO}`);
  expect(host.querySelector('[role="status"]')!.textContent).toBe('Removed.');
  expect(host.querySelector('a')).toBeNull();
});

it('says so when it was not added, and offers no Undo', async () => {
  answer = () => new Response('{}', { status: 500 });
  await press();
  expect(host.querySelector('[role="status"]')!.textContent).toBe(
    'We could not add that. Try again.',
  );
  expect(host.querySelector('button')!.textContent).toBe('Add to shortlist');
});
