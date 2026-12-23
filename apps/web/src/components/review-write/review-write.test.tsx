// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { safeReturnPath } from '../sharing/return-path';
import { canonicalPath } from '@/lib/hosts';
import { routeTemplate, scrubText } from '@/lib/sentry-scrub';
import { isNeverIndexed } from '@/proxy';

/** HZ-05 web review link: who may write, what is sent, and that the token stays out of logs. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const open = vi.fn();
const write = vi.fn();
vi.mock('./review-write-client', () => ({
  reviewWriteApi: {
    open: (...a: unknown[]) => open(...a) as Promise<unknown>,
    write: (...a: unknown[]) => write(...a) as Promise<unknown>,
  },
}));
const { ReviewWritePage } = await import('./ReviewWritePage');

// Not a secret. The capitals and `_` prove the path keeps its case.
const TOKEN = 'test-only-review-link-token-PAD_Ab';
const PROJECT = '00000000-0000-4000-8000-000000000001';
const job = { project_id: PROJECT, project_title: 'Kitchen', professional_name: 'Asha' };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  open.mockReset();
  write.mockReset();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
const show = async (signInOn = true) => {
  act(() => root.render(<ReviewWritePage token={TOKEN} signInOn={signInOn} />));
  await flush();
};
const setValue = (el: Element, value: string) =>
  act(() => {
    const proto = Object.getPrototypeOf(el) as object;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('ReviewWritePage', () => {
  it('asks a signed-out visitor to sign in and come back to the same link', async () => {
    open.mockResolvedValue({ ok: false, status: 401, code: 'UNAUTHORIZED', details: {} });
    await show();
    const href = host.querySelector('a[href^="/sign-in"]')!.getAttribute('href')!;
    expect(safeReturnPath(new URL(href, 'https://x.test').searchParams.get('next') ?? '')).toBe(
      `/reviews/${TOKEN}`,
    );
    expect(host.querySelector('form')).toBeNull();
  });

  it.each([
    [403, {}, 'This link is for the homeowner of this job.'],
    [404, {}, 'This review link is not available.'],
    [409, { rule: 'link_expired' }, 'This link has been used or has expired.'],
  ])('draws no form for a %i answer', async (status, details, words) => {
    open.mockResolvedValue({ ok: false, status, code: 'X', details });
    await show();
    expect(host.textContent).toContain(words);
    expect(host.querySelector('form')).toBeNull();
  });

  it('sends the rating, the words and the link token once both are filled in', async () => {
    open.mockResolvedValue({ ok: true, data: { ...job, already_reviewed: false } });
    write.mockResolvedValue({ ok: true, data: {} });
    await show();
    const send = () => host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(send().disabled).toBe(true);
    await act(() =>
      Promise.resolve(host.querySelector<HTMLInputElement>('input[value="4"]')!.click()),
    );
    setValue(host.querySelector('textarea')!, '  Neat work and the site was left clean.  ');
    expect(send().disabled).toBe(false);
    await act(() => Promise.resolve(send().click()));
    await flush();
    expect(write).toHaveBeenCalledWith(PROJECT, {
      rating: 4,
      body: 'Neat work and the site was left clean.',
      answers: {},
      request_token: TOKEN,
    });
    expect(host.textContent).toContain('Thank you.');
  });

  it('keeps the token out of the index, the error reports and the lower-casing redirect', () => {
    expect(isNeverIndexed(`/reviews/${TOKEN}`)).toBe(true);
    expect(canonicalPath(`/reviews/${TOKEN}`)).toBeNull();
    for (const seen of [
      routeTemplate(`https://tatva.example/reviews/${TOKEN}`),
      routeTemplate(`/api/v1/review-requests/${TOKEN}`),
      scrubText(`GET /api/v1/review-requests/${TOKEN} failed`),
      scrubText(`at https://tatva.example/reviews/${TOKEN}`),
    ])
      expect(seen).not.toContain(TOKEN);
  });
});
