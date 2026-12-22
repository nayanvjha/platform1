// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixFor, ProChecklist } from './ProChecklist';

/** HZ-02 web checklist: status in words, each item ticked or with its fix, the preview banner. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RULE =
  'Tatva lists only verified professionals with a complete profile. No one pays to appear higher.';
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const profile = {
  id: id(1),
  slug: 'test-pro',
  display_name: 'TEST Pro',
  business_name: null,
  headline: null,
  bio: null,
  primary_category: { id: id(2), slug: 'carpenters', name: 'Carpenter' },
  categories: [{ id: id(2), slug: 'carpenters', name: 'Carpenter' }],
  services: [],
  localities: [],
  years_experience: null,
  team_size: null,
  cover: null,
  verification: {
    verified_at: null,
    checked_doc_types: [],
    coa_checked_at: null,
    references_confirmed: 0,
    checks: [],
  },
  first_reply_median_s: null,
  projects: [],
  share_url: '/professionals/test-pro',
  viewer: null,
  is_sample: false,
};

let host: HTMLDivElement;
let root: Root;
let completeness: () => Response;
beforeEach(() => {
  completeness = () =>
    json(200, {
      missing: [
        {
          code: 'service_area',
          label: 'At least one area you work in',
          reason: 'Clients search by area.',
          jump_to: 'registration.areas',
        },
        {
          code: 'headline',
          label: 'A headline of 10 to 80 characters',
          reason: 'It is the first line clients read on your card.',
          jump_to: 'profile.headline',
        },
      ],
      visible: false,
      reason_if_hidden: 'Hidden: add a headline of 10 to 80 characters.',
      rule: RULE,
    });
  vi.stubGlobal('fetch', (url: string) => {
    if (url.endsWith('/professionals/me/completeness')) return Promise.resolve(completeness());
    if (url.endsWith('/professionals/me/preview'))
      return Promise.resolve(
        json(200, { preview_of: 'draft', banner: 'Only you can see this preview', profile }),
      );
    return Promise.resolve(json(404, {}));
  });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const flush = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });

describe('ProChecklist', () => {
  it('says what is missing in words, links the web fix, and opens the preview', async () => {
    act(() => root.render(<ProChecklist />));
    await flush();
    expect(host.textContent).toContain('Hidden from clients, 2 things missing');
    expect(host.textContent).toContain('About you');
    expect(host.querySelector('a[href="/professionals/register?step=areas"]')).not.toBeNull();
    expect(host.textContent).toContain('Add it in the Tatva app');
    expect(host.textContent).toContain(RULE);
    const open = [...host.querySelectorAll('button')].find((b) =>
      /Preview as client/.test(b.textContent ?? ''),
    )!;
    await act(async () => {
      open.click();
      await Promise.resolve();
    });
    expect(host.textContent).toContain('Only you can see this preview');
    expect(host.textContent).toContain('Not verified yet');
    // FR-4: the card as the directory lists it, then the profile and the first project.
    expect(host.textContent).toContain('Your card in the directory');
    expect(host.querySelector('span.t-title-3')?.textContent).toBe(profile.display_name);
    expect(host.textContent).toContain(profile.primary_category.name);
    expect(host.textContent).toContain('Your first project');
  });

  it('asks a signed-out visitor to sign in', async () => {
    completeness = () =>
      json(401, { error: { code: 'UNAUTHENTICATED', message: 'x', details: {} } });
    act(() => root.render(<ProChecklist />));
    await flush();
    expect(host.textContent).toContain('Sign in');
  });

  it('maps fixes to the registration steps only', () => {
    expect(fixFor('registration.preferences')?.href).toBe('/professionals/register?step=work');
    expect(fixFor('portfolio')).toBeNull();
  });
});
