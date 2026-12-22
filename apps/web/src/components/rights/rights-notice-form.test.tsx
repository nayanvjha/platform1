// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** PT-10 FR-5: the public rights notice form, API mocked. Fails without the form. */
type Init = { method?: string; body?: unknown };
type Reply =
  | { ok: true; data: unknown; status: number }
  | { ok: false; status: number; code: string; details: Record<string, unknown> };
const memberFetch = vi.fn<(path: string, schema: unknown, init?: Init) => Promise<Reply>>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: Init) => memberFetch(path, schema, init),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { RightsNoticeForm, RIGHTS_NOTICE_COPY: C } = await import('./RightsNoticeForm');

let root: Root;
let host: HTMLDivElement;
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });
};

function type(label: string, value: string) {
  const l = [...document.querySelectorAll('label')].find((e) => e.textContent === label);
  const el = document.getElementById(l!.htmlFor) as HTMLInputElement | HTMLTextAreaElement;
  const proto = Object.getPrototypeOf(el) as object;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function fillAndSend() {
  type(C.name, 'Kiran Rao');
  type(C.email, 'kiran@example.com');
  type(C.work, 'My photograph of a teak bedroom.');
  type(C.ref, 'https://tatva.example/ideas/123');
  type(C.signature, 'Kiran Rao');
  const box = document.querySelector('input[type=checkbox]') as HTMLInputElement;
  act(() => box.click());
  const form = document.querySelector('form')!;
  act(() => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await flush();
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  memberFetch.mockReset();
  act(() => root.render(<RightsNoticeForm />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('RightsNoticeForm (PT-10 FR-5)', () => {
  it('labels every field and keeps Send off until the statement is ticked', () => {
    for (const label of [C.name, C.email, C.work, C.ref, C.signature]) {
      const l = [...document.querySelectorAll('label')].find((e) => e.textContent === label);
      expect(l && document.getElementById(l.htmlFor)).toBeTruthy();
    }
    const send = [...document.querySelectorAll('button')].find((b) => b.textContent === C.send)!;
    expect(send.disabled).toBe(true);
  });

  it('sends the notice to the public route and shows the same received message', async () => {
    memberFetch.mockResolvedValue({
      ok: true,
      status: 202,
      data: { status: 'received', message: C.done },
    });
    await fillAndSend();
    expect(memberFetch).toHaveBeenCalledTimes(1);
    const [path, , init] = memberFetch.mock.calls[0]!;
    expect(path).toBe('/public/rights-notices');
    expect(init).toMatchObject({
      method: 'POST',
      body: {
        name: 'Kiran Rao',
        email: 'kiran@example.com',
        content_ref: 'https://tatva.example/ideas/123',
        statement: true,
        signature: 'Kiran Rao',
      },
    });
    expect((init!.body as Record<string, unknown>).website_url).toBeUndefined();
    expect(document.querySelector('[role=status]')?.textContent).toContain(C.done);
  });

  it('keeps the text and says so when rate limited', async () => {
    memberFetch.mockResolvedValue({ ok: false, status: 429, code: 'RATE_LIMITED', details: {} });
    await fillAndSend();
    expect(document.querySelector('[role=alert]')?.textContent).toBe(C.tooMany);
    const l = [...document.querySelectorAll('label')].find((e) => e.textContent === C.name)!;
    expect((document.getElementById(l.htmlFor) as HTMLInputElement).value).toBe('Kiran Rao');
  });

  it('refuses to send offline and sends nothing', async () => {
    const spy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await fillAndSend();
    expect(memberFetch).not.toHaveBeenCalled();
    expect(document.querySelector('[role=alert]')?.textContent).toBe(C.offline);
    spy.mockRestore();
  });
});
