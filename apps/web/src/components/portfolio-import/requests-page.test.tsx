// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestsPage } from './RequestsPage';

/** HZ-04 web: the client reads every fact the agreement covers before they can answer. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ID = '00000000-0000-4000-8000-000000000001';
const T = '2026-12-10T05:00:00.000Z';
const detail = {
  id: ID,
  status: 'pending',
  professional_name: 'TEST Professional',
  content: {
    title: 'Kitchen in Whitefield',
    room_type: 'kitchen',
    year: 2026,
    locality: 'Whitefield',
    description: 'Oak and lime plaster.',
    ai_edited: true,
    images: [
      {
        id: '00000000-0000-4000-8000-000000000002',
        thumb_url: null,
        display_url: null,
        caption: 'TEST caption',
      },
    ],
    area_sqft: 1200,
    budget_band: '5_to_15l',
    scope: ['renovation'],
  },
  agreement: { version: 'v-test', text: 'Server supplied agreement text for the test.' },
  can: { grant: true, decline: true, withdraw: false },
  requested_at: T,
  granted_at: null,
  declined_at: null,
  revoked_at: null,
  cancelled_at: null,
};
const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

let host: HTMLDivElement;
let root: Root;
const calls: { url: string; headers: Headers }[] = [];
beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    calls.push({ url, headers: new Headers(init?.headers) });
    return Promise.resolve(
      url.endsWith(ID)
        ? json(detail)
        : json({
            data: [
              {
                id: ID,
                status: 'pending',
                professional_name: 'TEST Professional',
                title: 'Kitchen in Whitefield',
                requested_at: T,
              },
            ],
          }),
    );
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
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });

describe('RequestsPage', () => {
  it('shows the job facts, room, place, words, captions and the edited note, and asks for them', async () => {
    act(() => root.render(<RequestsPage />));
    await flush();
    act(() => host.querySelector<HTMLElement>(`[data-testid="request-${ID}"]`)!.click());
    await flush();
    const text = host.textContent ?? '';
    expect(text).toContain('1,200 sq ft · 5 to 15 lakh · Renovation');
    expect(text).toContain('Kitchen, Whitefield, 2026');
    expect(text).toContain('Oak and lime plaster.');
    expect(text).toContain('TEST caption');
    expect(text).toContain('digitally edited or generated');
    // Without this word the server would send the facts inside the description instead.
    const read = calls.find((c) => c.url.endsWith(ID))!;
    expect(read.headers.get('x-tatva-client-features')).toBe('consent_facts');
  });
});
