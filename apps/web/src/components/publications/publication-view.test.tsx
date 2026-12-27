// @vitest-environment jsdom
import { PublicPublication } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isNeverIndexed, proxy } from '@/proxy';
import { PUBLICATION_COPY as C } from './publication-copy';
import { PublicationView } from './PublicationView';

/**
 * PT-08 web: the public page of a published board shows the title, the display name, the date and
 * the ticked items only; the "gone" words are the shared link words; member pages are never
 * indexed. TEST FIXTURE data only.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FIXTURE = PublicPublication.parse({
  id: '00000000-0000-4000-8000-00000000a801',
  kind: 'board',
  title: 'Calm living room',
  display_name: 'Asha K.',
  published_at: '2026-12-19T06:30:00.000Z',
  items: [
    { kind: 'note', text: 'Keep the window wall clear' },
    { kind: 'swatch', hex: '#d9cbb0', name: 'Warm sand' },
    { kind: 'swatch', hex: 'red;background:url(x)', name: 'Odd value' },
    { kind: 'label', text: 'Low seating' },
  ],
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('PT-08 public publication page', () => {
  it('shows the title, the display name and every ticked item, nothing else', () => {
    act(() => root.render(<PublicationView data={FIXTURE} />));
    const text = host.textContent ?? '';
    expect(host.querySelector('h1')?.textContent).toBe('Calm living room');
    expect(text).toContain(C.published_by('Asha K.'));
    expect(text).toContain('19 December 2026');
    expect(text).toContain(C.not_indexed);
    expect(host.querySelectorAll('li')).toHaveLength(4);
    expect(text).toContain('Keep the window wall clear');
    expect(text).toContain('Low seating');
    expect(text).toContain('#D9CBB0');
    expect(text).not.toMatch(/@|\+91|\d{10}/);
  });

  it('a concept shows its picture with the label and what it is not (FR-5)', () => {
    const data = PublicPublication.parse({
      ...FIXTURE,
      kind: 'ai_concept',
      items: [
        {
          kind: 'picture',
          label: 'Made with Tatva AI',
          url: 'https://img.test/a.jpg',
          width: 1200,
          height: 900,
        },
      ],
    });
    act(() => root.render(<PublicationView data={data} />));
    expect(host.querySelector('img')?.getAttribute('src')).toBe('https://img.test/a.jpg');
    expect(host.querySelector('[data-testid="publication-label"]')?.textContent).toBe(
      'Made with Tatva AI',
    );
    expect(host.textContent).toContain('Level 1: Visual idea only');
    expect(host.textContent).toContain(C.concept_note);
    expect(host.textContent).not.toContain(C.items_heading);
    expect(host.textContent).toContain('Report this page');
  });

  it('paints only a well-formed colour value', () => {
    act(() => root.render(<PublicationView data={FIXTURE} />));
    const swatches = host.querySelectorAll<HTMLElement>('[data-kind="swatch"] span[aria-hidden]');
    expect(swatches[0]!.style.backgroundColor).not.toBe('');
    expect(swatches[1]!.getAttribute('style')).toBeNull();
  });

  it('uses the shared "private or has expired" words for every page that is not live', () => {
    expect(C.gone).toBe('This link is private or has expired.');
  });

  it('never lets search engines list a member page', () => {
    expect(isNeverIndexed('/p/00000000-0000-4000-8000-00000000a801')).toBe(true);
    expect(isNeverIndexed('/products')).toBe(false);
  });

  it('sends noindex in the header of every published page, even with indexing on (AC-8)', () => {
    vi.stubEnv('PUBLIC_HOST', 'www.example.test');
    vi.stubEnv('ADMIN_HOST', 'console.example.test');
    vi.stubEnv('PUBLIC_INDEXING', 'on');
    const robots = (path: string) =>
      proxy(
        new NextRequest(`https://www.example.test${path}`, {
          headers: { host: 'www.example.test' },
        }),
      ).headers.get('x-robots-tag');
    for (let n = 0; n < 20; n++)
      expect(robots(`/p/00000000-0000-4000-8000-0000000a8${String(n).padStart(3, '0')}`)).toBe(
        'noindex, nofollow',
      );
    // The check can tell the difference: a public list page is indexed with the same settings.
    expect(robots('/products')).toBe('index, follow');
    vi.unstubAllEnvs();
  });
});
