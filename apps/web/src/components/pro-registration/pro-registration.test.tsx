// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProRegistration } from './ProRegistration';

/** HZ-01 web registration: loading, saved values on reload, validation and a save. TEST FIXTURES only. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = '00000000-0000-4000-8000-000000000a01';
const L = '00000000-0000-4000-8000-000000000b01';
const S = '00000000-0000-4000-8000-000000000c01';
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const draft = (over: Record<string, unknown> = {}) => ({
  status: 'draft',
  primary_category_id: A,
  additional_category_ids: [],
  locality_ids: [L],
  pincodes: ['122001'],
  travel_limit_km: 10,
  remote_ok: true,
  budget_bands: ['under_5l'],
  languages: ['en'],
  style_ids: [],
  registration_number_requested: false,
  next_step: 'styles',
  missing: [],
  ...over,
});

let host: HTMLDivElement;
let root: Root;
let calls: { url: string; method: string; body: unknown }[];
let registration: () => Response;

beforeEach(() => {
  calls = [];
  registration = () => json(200, draft());
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const path = url.replace('/api/v1', '');
    const method = init?.method ?? 'GET';
    calls.push({
      url: path,
      method,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    if (path === '/professionals/me/registration') return Promise.resolve(registration());
    if (path.startsWith('/taxonomy/categories'))
      return Promise.resolve(
        json(200, {
          data: [
            {
              id: A,
              slug: 'test-trade',
              name: 'TEST trade',
              description: null,
              sort_order: 1,
              requires_registration: null,
              version: 1,
            },
          ],
        }),
      );
    if (path === '/locations')
      return Promise.resolve(
        json(200, {
          data: [{ id: L, slug: 'test-area', name: 'TEST area', zone: null, sort_order: 1 }],
        }),
      );
    if (path === '/taxonomy/styles')
      return Promise.resolve(
        json(200, { data: [{ id: S, slug: 'test-style', name: 'TEST style', descriptor: null }] }),
      );
    if (path === '/professionals/me/areas')
      return Promise.resolve(json(200, draft({ pincodes: ['122001', '122002'] })));
    return Promise.resolve(json(500, {}));
  });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const render = async (step?: string) => {
  act(() => root.render(<ProRegistration initialStep={step} />));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};
const text = () => host.textContent ?? '';

describe('ProRegistration', () => {
  it('says the page is not available when the server answers 404', async () => {
    registration = () =>
      json(404, { error: { code: 'NOT_FOUND', message: 'm', details: {}, request_id: 'r' } });
    await render();
    expect(text()).toContain("This part of Tatva isn't available yet.");
  });

  it('offers sign-in when signed out', async () => {
    registration = () =>
      json(401, { error: { code: 'UNAUTHENTICATED', message: 'm', details: {}, request_id: 'r' } });
    await render();
    expect(host.querySelector('a[href^="/sign-in?next="]')).not.toBeNull();
  });

  it('resumes on the saved step with the saved values', async () => {
    await render('5');
    expect(text()).toContain('Step 5 of 6');
    await render('4');
    expect(text()).toContain('Step 4 of 6: Your work');
    const checked = [...host.querySelectorAll<HTMLInputElement>('input:checked')].map(
      (i) => i.parentElement?.textContent,
    );
    expect(checked).toEqual(['Up to 5 lakh rupees', 'English']);
  });

  it('does not open a step past what is saved', async () => {
    registration = () => json(200, draft({ next_step: 'areas', locality_ids: [], pincodes: [] }));
    await render('6');
    expect(text()).toContain('Step 2 of 6');
  });

  it('shows the pincode problem at the field and keeps what was typed', async () => {
    await render('3');
    const input = host.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!;
    act(() => {
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set as (
        this: HTMLInputElement,
        v: string,
      ) => void;
      set.call(input, '12345');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Add')!;
    act(() => {
      add.click();
    });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      'Enter a six-digit pincode.',
    );
    expect(input.value).toBe('12345');
  });

  it('saves the reach step with the areas call and moves on', async () => {
    await render('3');
    const save = [...host.querySelectorAll('button')].find(
      (b) => b.textContent === 'Save and continue',
    )!;
    act(() => {
      save.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const put = calls.find((c) => c.url === '/professionals/me/areas');
    expect(put?.method).toBe('PUT');
    expect(put?.body).toEqual({
      locality_ids: [L],
      pincodes: ['122001'],
      travel_limit_km: 10,
      remote_ok: true,
    });
    expect(text()).toContain('Step 4 of 6');
  });

  it('shows the listing rule and the draft status on the last step', async () => {
    registration = () => json(200, draft({ next_step: 'listing_rule' }));
    await render('6');
    expect(text()).toContain('Tatva lists only verified professionals with a complete profile.');
    expect(text()).toContain('No one pays to appear higher.');
    expect(host.querySelector('[data-testid="draft-status"]')?.textContent).toContain('draft');
  });
});
