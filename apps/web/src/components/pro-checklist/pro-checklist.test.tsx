// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checklistItemFrom, checklistItemPath } from '@/lib/checklist-path';
import { PictureForm } from './ChecklistForms';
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

  it('opens at the item a link named, with its form ready (HZ-02 FR-5)', async () => {
    act(() => root.render(<ProChecklist startAt="headline" />));
    await flush();
    const row = document.activeElement!;
    expect(row.tagName).toBe('LI');
    expect(row.querySelector('form')).not.toBeNull();
    expect(checklistItemPath('headline')).toBe('/professionals/checklist?item=headline');
    expect(checklistItemFrom('headline')).toBe('headline');
    for (const bad of [undefined, 'nope', ['headline', 'bio']])
      expect(checklistItemFrom(bad)).toBeNull();
  });

  it('asks a signed-out visitor to sign in', async () => {
    completeness = () =>
      json(401, { error: { code: 'UNAUTHENTICATED', message: 'x', details: {} } });
    act(() => root.render(<ProChecklist />));
    await flush();
    expect(host.textContent).toContain('Sign in');
  });

  it('sends a picture through the file pipeline, then keeps it for the check', async () => {
    const FILE = id(9);
    const seen: string[] = [];
    const read = globalThis.fetch as unknown as (url: string) => Promise<Response>;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (method === 'GET') return read(url);
      seen.push(
        `${method} ${url.replace(/^.*\/api\/v1/, '')}${typeof init?.body === 'string' ? ` ${init.body}` : ''}`,
      );
      if (url.endsWith('/files'))
        return Promise.resolve(
          json(201, {
            file_id: FILE,
            upload: {
              url: 'https://storage.test/up',
              fields: {},
              expires_at: '2026-12-23T10:00:00.000Z',
            },
          }),
        );
      if (url === 'https://storage.test/up')
        return Promise.resolve(new Response(null, { status: 204 }));
      if (url.endsWith('/complete'))
        return Promise.resolve(
          json(200, {
            file_id: FILE,
            purpose: 'cover',
            scan_status: 'pending',
            moderation_status: 'pending',
            exif_stripped: false,
            ready: false,
            width: null,
            height: null,
          }),
        );
      return Promise.resolve(json(500, {}));
    });
    const onSaved = vi.fn(() => Promise.resolve());
    act(() => root.render(<PictureForm onSaved={onSaved} />));
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    const choose = async (file: File) => {
      // jsdom's File has no arrayBuffer; browsers do.
      Object.defineProperty(file, 'arrayBuffer', {
        value: () => Promise.resolve(new ArrayBuffer(1)),
      });
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      act(() => {
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await act(() => new Promise((done) => setTimeout(done, 50)));
    };
    await choose(new File(['x'], 'plan.pdf', { type: 'application/pdf' }));
    expect(seen).toEqual([]);
    expect(host.textContent).toContain('Choose a JPEG, PNG or WebP picture.');
    await choose(new File(['x'], 'me.jpg', { type: 'image/jpeg' }));
    expect(seen[0]).toContain('POST /files {"purpose":"cover","mime":"image/jpeg"');
    expect(seen.at(-1)).toBe(
      `PUT /professionals/me/photo-checks/profile_photo {"file_id":"${FILE}"}`,
    );
    // The last call failed here, so the page says so and does not claim it was saved.
    expect(onSaved).not.toHaveBeenCalled();
    expect(host.textContent).toContain("That picture didn't send. Try again.");
  });

  it('has a web fix for every item the server can name', () => {
    expect(fixFor('registration.areas')).toMatchObject({
      href: '/professionals/register?step=areas',
    });
    expect(fixFor('registration.preferences')).toMatchObject({
      href: '/professionals/register?step=work',
    });
    for (const f of ['headline', 'bio', 'cover'])
      expect(fixFor(`profile.${f}`)).toEqual({ kind: 'form', form: f });
    expect(fixFor('portfolio', true)).toMatchObject({ href: '/account/portfolio-import' });
    // While the import is off, the page says in words where a project is added.
    expect(fixFor('portfolio', false)).toBeNull();
  });

  it('saves a headline here: a short one is refused in words, a good one is sent', async () => {
    const sent: { url: string; init: RequestInit }[] = [];
    const read = globalThis.fetch as unknown as (url: string) => Promise<Response>;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (init?.method !== 'PATCH') return read(url);
      sent.push({ url, init });
      return Promise.resolve(json(500, {}));
    });
    act(() => root.render(<ProChecklist />));
    await flush();
    const button = (label: RegExp) =>
      [...host.querySelectorAll('button')].find((b) =>
        label.test(b.getAttribute('aria-label') ?? b.textContent ?? ''),
      )!;
    act(() => button(/^Add: A headline/).click());
    const input = host.querySelector('input')!;
    const type = (value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          input,
          value,
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    const submit = async () => {
      act(() => {
        input.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      await flush();
    };
    type('Short');
    await submit();
    expect(sent).toHaveLength(0);
    expect(host.textContent).toContain('Write 10 to 80 characters. You have 5.');
    type('  Calm homes in small flats ');
    await submit();
    expect(sent[0]!.url).toMatch(/\/professionals\/me$/);
    expect(JSON.parse(sent[0]!.init.body as string)).toEqual({
      headline: 'Calm homes in small flats',
    });
    // A failed save says so and keeps the words.
    expect(host.textContent).toContain("That didn't save. Try again.");
    expect(input.value).toBe('  Calm homes in small flats ');
  });
});
