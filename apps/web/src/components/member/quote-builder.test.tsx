// @vitest-environment jsdom
import {
  blankDraftLine,
  CONFIRMED_STAGE_MISSING,
  QUOTE_BUILDER_WORDS as B,
  QUOTE_WORDS as Q,
  type QuoteDraft,
} from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** INT-05 FR-3 to FR-5, the professional's side on the web. Every figure is a TEST FIXTURE. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no modal dialogs.
Object.assign(HTMLDialogElement.prototype, {
  showModal(this: HTMLDialogElement) {
    this.open = true;
  },
  close(this: HTMLDialogElement) {
    this.open = false;
  },
});
type Init = { method?: string; body?: unknown };
const memberFetch = vi.fn<(path: string, schema: unknown, init?: Init) => Promise<unknown>>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: Init) => memberFetch(path, schema, init),
}));
const { QuoteBuilder } = await import('./QuoteBuilder');
const { ProQuotes } = await import('./ProQuotes');
const { PublicQuote } = await import('./PublicQuote');

const JOB = '00000000-0000-4000-8000-00000000d021';
const K = '00000000-0000-4000-8000-00000000d0a1';
const m = (n: number) => ({ paise: n * 100, display: `₹${n.toLocaleString('en-IN')}` });
const ok = (data: unknown) => ({ ok: true, status: 200, data });
const doc = (issues: object[] = [], over: object = {}) => ({
  version: 1,
  status: 'draft',
  quote_number: null,
  valid_until: '2027-01-20',
  expired: false,
  business: null,
  business_note: null,
  rooms: [],
  totals: { subtotal: m(500), discount: m(0), tax: m(90), round_off: m(0), total: m(590) },
  tax_rows: [],
  fee_options: [],
  milestones: [],
  amount_in_words: '',
  payment_terms: '',
  terms: '',
  issues,
  ...over,
});
const draft = (over: Partial<QuoteDraft> = {}): QuoteDraft =>
  ({
    job_id: JOB,
    job_title: 'Kitchen',
    client_name: 'Asha',
    version: 1,
    saved: true,
    needs_reason: false,
    business_ready: true,
    gst_registered: true,
    body: {
      lines: [{ ...blankDraftLine(K, 'Kitchen'), label: 'Loft', rate_paise: 50_000 }],
      payment_terms: '',
      gst_mode: 'exclusive',
      place_of_supply_state_code: '06',
      document_discount: null,
      round_to_rupee: true,
      valid_until: '2027-01-20',
      milestones: [],
    },
    fee_options: [],
    document: doc(),
    ...over,
  }) as QuoteDraft;

let served: QuoteDraft;
let saveAnswer: () => unknown;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  served = draft();
  saveAnswer = () => ok(doc());
  memberFetch.mockReset();
  memberFetch.mockImplementation((path, _s, init) => {
    if (init?.method === 'PUT') return Promise.resolve(saveAnswer());
    if (path.endsWith('/draft/priced')) return Promise.resolve(ok(served));
    if (path.endsWith('/document'))
      return Promise.resolve(ok(doc([], { status: 'sent', quote_number: 'QT/2026-27/0004' })));
    if (path.endsWith('/draft/send')) return Promise.resolve(ok(null));
    return Promise.resolve({ ok: false, status: 404, code: 'NOT_FOUND', details: {} });
  });
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});
const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const button = (name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  );
const field = (label: string) =>
  [...host.querySelectorAll('label')]
    .find((l) => l.textContent.startsWith(label))!
    .querySelector<HTMLInputElement>('input, select')!;
const type = (el: HTMLInputElement, value: string) =>
  act(() => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  });
const calls = (method: string) => memberFetch.mock.calls.filter(([, , i]) => i?.method === method);
const press = async (name: string) => {
  act(() => button(name)!.click());
  await settle();
};
/** The sending button inside the question, which the page asks before anything goes out. */
const confirmSend = async () => {
  const ask = host.querySelector('dialog[open]')!;
  act(() => [...ask.querySelectorAll('button')].find((b) => b.textContent === B.send)!.click());
  await settle();
};
const draw = async (node: React.ReactNode) => {
  act(() => root.render(node));
  await settle();
};

describe('the quote builder', () => {
  it('a line with no rate says so, and the total says it is not the whole price', async () => {
    const line = (key: string, rate_paise: number) => ({
      ...blankDraftLine(key, 'Bedroom'),
      label: 'Wardrobe',
      rate_paise,
    });
    const other = '00000000-0000-4000-8000-00000000d0a2';
    const lineOut = (line_id: string, n: number) => ({ line_id, amount: m(n) });
    served = draft({
      body: { ...draft().body, lines: [line(K, 0), line(other, 50_000)] },
      document: doc([], { rooms: [{ lines: [lineOut(K, 0), lineOut(other, 500)] }] }) as never,
    });
    act(() => root.render(<QuoteBuilder jobId={JOB} />));
    await settle();
    expect(host.textContent).toContain('Rate needed');
    expect(host.textContent).not.toMatch(/₹0(?!\d)/);
    expect(host.querySelector('[data-testid="quote-send"] h2')!.textContent).toBe(
      'Total ₹590, so far. One item needs a rate',
    );
  });

  it('saves what was typed as whole paise, and hides the total until it is saved', async () => {
    await draw(<QuoteBuilder jobId={JOB} />);
    expect(host.textContent).toContain('₹590');
    type(field('Rate in rupees'), '1,250.50');
    expect(host.querySelector('[data-testid=save-state]')?.textContent).toBe(B.notSaved);
    expect(host.textContent).not.toContain('₹590');
    await settle(1_000);
    const [path, , init] = calls('PUT')[0]!;
    expect(path).toBe(`/projects/${JOB}/estimates/draft/priced`);
    expect((init!.body as { lines: { rate_paise: number }[] }).lines[0]!.rate_paise).toBe(125_050);
    expect(calls('PUT')[1]![0]).toMatch(/fee-options$/);
    expect(host.querySelector('[data-testid=save-state]')?.textContent).toBe(B.saved);
  });

  it('works out the total while a change is on its way (FR-3)', async () => {
    served = draft({ gst_registered: false });
    await draw(<QuoteBuilder jobId={JOB} />);
    type(field('Rate in rupees'), '1,250');
    expect(calls('PUT')).toHaveLength(0);
    expect(host.querySelector('[data-testid=quote-send] h2')?.textContent).toContain(
      'Rs\u00a01,250.00',
    );
    await settle(1_000);
    expect(host.querySelector('[data-testid=quote-send] h2')?.textContent).toContain('₹590');
  });

  it('never says saved after a failed save, and sends the same words on "Save now"', async () => {
    saveAnswer = () => ({ ok: false, status: 0, code: 'NETWORK', details: {} });
    await draw(<QuoteBuilder jobId={JOB} />);
    type(field('Item'), 'Wardrobe');
    await settle(1_000);
    expect(host.querySelector('[data-testid=save-state]')?.textContent).toBe(B.notSaved);
    expect(field('Item').value).toBe('Wardrobe');
    saveAnswer = () => ok(doc());
    await press('Save now');
    expect(JSON.stringify(calls('PUT').at(-2)![2])).toContain('Wardrobe');
    expect(host.querySelector('[data-testid=save-state]')?.textContent).toBe(B.saved);
  });

  it('lists what is open with a way to it, and does not send', async () => {
    served = draft({
      document: doc([
        { code: 'line_tax_rate_missing', line_id: K, message: 'Choose the GST rate.' },
      ]) as never,
      needs_reason: true,
    });
    await draw(<QuoteBuilder jobId={JOB} />);
    await press(B.send);
    const list = host.querySelector('[data-testid=quote-issues]')!;
    expect(list.textContent).toContain('Loft: Choose the GST rate.');
    expect(list.textContent).toContain(B.reasonNeeded);
    expect(calls('POST')).toEqual([]);
    Element.prototype.scrollIntoView = vi.fn();
    await press(`${B.goTo}: Loft: Choose the GST rate.`);
    expect(document.activeElement).toBe(field('Item'));
  });

  it('names the options its milestones do not fit when the quote is not sent', async () => {
    const answer = memberFetch.getMockImplementation()!;
    memberFetch.mockImplementation((path, s, init) =>
      path.endsWith('/draft/send')
        ? Promise.resolve({
            ok: false,
            status: 409,
            code: 'PROJECT_STATE',
            details: { reason: 'stages_over_option', options: ['Lite', 'Basic'] },
          })
        : answer(path, s, init),
    );
    await draw(<QuoteBuilder jobId={JOB} />);
    await press(B.send);
    await confirmSend();
    expect(host.textContent).toContain('more than "Lite" and "Basic"');
  });

  it('a confirmed stage cannot be changed or removed, and a refused send names it', async () => {
    const done = {
      milestone_key: K,
      title: 'Shelf fitted',
      planned_date: '2026-01-01',
      amount: { basis: 'fixed' as const, amount_paise: 600_000 },
    };
    const other = { ...done, milestone_key: JOB, title: 'Doors', planned_date: '2099-01-01' };
    served = draft({ confirmed_stages: [K] });
    served = { ...served, body: { ...served.body, milestones: [done, other] } };
    const answer = memberFetch.getMockImplementation()!;
    memberFetch.mockImplementation((path, s, init) =>
      path.endsWith('/draft/send')
        ? Promise.resolve({
            ok: false,
            status: 400,
            code: 'VALIDATION_FAILED',
            details: {
              issues: [
                { path: '$.milestones', rule: CONFIRMED_STAGE_MISSING, stage: 'Shelf fitted' },
              ],
            },
          })
        : answer(path, s, init),
    );
    await draw(<QuoteBuilder jobId={JOB} />);
    const inputs = (n: number) =>
      [...host.querySelectorAll<HTMLInputElement>(`[id="at-stage:${n}"] input`)].map(
        (i) => i.disabled,
      );
    expect(inputs(0)).toEqual([true, true, true]);
    expect(inputs(1)).toEqual([false, false, false]);
    expect(host.textContent).toContain(B.stageConfirmed);
    expect(button(B.removeLine('Shelf fitted'))).toBeUndefined();
    expect(button(B.removeLine('Doors'))).toBeDefined();
    await press(B.send);
    await confirmSend();
    expect(host.textContent).toContain(B.stageMissing(['Shelf fitted']));
  });

  it('sends, then shows the number, the link and WhatsApp', async () => {
    await draw(<QuoteBuilder jobId={JOB} />);
    await press(B.send);
    expect(calls('POST')).toEqual([]);
    await confirmSend();
    expect(calls('POST')[0]![0]).toBe(`/projects/${JOB}/estimates/draft/send`);
    expect(host.textContent).toContain(B.sent('QT/2026-27/0004'));
    expect(button(B.copyLink)).toBeDefined();
    expect(button(B.whatsapp)).toBeDefined();
    expect(host.textContent).not.toMatch(/\bpay now\b|\bbest\b|recommend/i);
  });
});

it('lists quotes with what happened, and an indication is never an acceptance', async () => {
  memberFetch.mockResolvedValue(
    ok({
      items: [
        {
          job_id: JOB,
          job_title: 'Kitchen',
          client_name: 'Asha',
          version: 2,
          quote_number: 'QT/1',
          status: 'sent',
          total: m(590),
          valid_until: null,
          view_count: 3,
          last_viewed_at: null,
          indicated_option: 'Design only',
          decline_reason: null,
        },
      ],
      to_start: [{ job_id: K, job_title: 'Bath', client_name: 'Ravi' }],
    }),
  );
  await draw(<ProQuotes />);
  expect(host.textContent).toContain(B.viewed(3));
  expect(host.textContent).toContain('This is not an acceptance.');
  expect(host.querySelector(`a[href="/pro/quotes/${K}"]`)?.textContent).toBe('Ravi, Bath');
});

it('opens a link without offering to accept, and says when it is gone', async () => {
  memberFetch.mockResolvedValue(ok(doc([], { status: 'sent', quote_number: 'QT/1' })));
  await draw(<PublicQuote token="t" />);
  expect(host.textContent).toContain(B.linkAccept);
  expect(button(Q.accept)).toBeUndefined();
  act(() => root.render(null));
  memberFetch.mockResolvedValue({ ok: false, status: 404, code: 'NOT_FOUND', details: {} });
  await draw(<PublicQuote token="u" />);
  expect(host.textContent).toContain(B.linkGone);
});
