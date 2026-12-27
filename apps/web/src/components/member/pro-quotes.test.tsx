// @vitest-environment jsdom
import { ProQuoteList, QUOTE_BUILDER_WORDS, QUOTE_WORDS } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProQuotes } from './ProQuotes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** INT-05 FR-5: the professional's Quotes list. TEST FIXTURES only. */
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const quote = {
  job_id: id(1),
  job_title: 'TEST kitchen',
  client_name: 'Asha',
  version: 2,
  quote_number: 'QT-1',
  status: 'sent',
  total: { paise: 1_000_000, display: 'Rs 10,000' },
  valid_until: null,
  view_count: 0,
  last_viewed_at: null,
  indicated_option: null,
  decline_reason: null,
};
let host: HTMLDivElement;
let root: Root;
let answer: () => Response;

const list = (items: object[], to_start: object[] = []) => {
  const body = ProQuoteList.parse({ items, to_start });
  answer = () =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
};
beforeEach(() => {
  vi.stubGlobal('fetch', () => Promise.resolve(answer()));
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 10)));
const show = async () => {
  act(() => root.render(<ProQuotes />));
  await settle();
};

it('shows each quote with its total and where it stands, and says a fee is extra only while one is open', async () => {
  list(
    [
      { ...quote, fee_options: 2 },
      {
        ...quote,
        job_id: id(2),
        status: 'accepted',
        total: { ...quote.total, display: 'Rs 12,000' },
      },
    ],
    [{ job_id: id(3), job_title: 'TEST wardrobe', client_name: 'Ravi' }],
  );
  await show();
  const [open, agreed] = [...host.querySelectorAll('[data-testid="pro-quotes"] > li')];
  expect(open!.textContent).toContain(`Rs 10,000. ${QUOTE_BUILDER_WORDS.status.sent}`);
  expect(open!.textContent).toContain(QUOTE_WORDS.plusFee);
  expect(agreed!.textContent).toContain(`Rs 12,000. ${QUOTE_BUILDER_WORDS.status.accepted}`);
  expect(agreed!.textContent).not.toContain(QUOTE_WORDS.plusFee);
  expect(host.querySelector(`a[href="/pro/quotes/${id(3)}"]`)!.textContent).toBe(
    'Ravi, TEST wardrobe',
  );
});

it('offers another try when the list cannot be read, and then shows it', async () => {
  answer = () => new Response('{}', { status: 500 });
  await show();
  expect(host.querySelector('[data-testid="pro-quotes"]')).toBeNull();
  list([]);
  act(() => host.querySelector<HTMLButtonElement>('[role="alert"] button')!.click());
  await settle();
  expect(host.textContent).toContain(QUOTE_BUILDER_WORDS.listEmpty);
});
