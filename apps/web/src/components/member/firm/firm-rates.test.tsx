// @vitest-environment jsdom
import type { FirmRateBook } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RateBook } from './FirmRatesPage';
import { RateFile } from './RateFile';
import { paiseOf, rateFileProblem } from './rates-api';
import { EXAMPLE_CSV, fakeRates, reader } from './testing/fake-rates';

/** The screens. Every rate here is made up. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Object.assign(HTMLDialogElement.prototype, {
  showModal(this: HTMLDialogElement) {
    this.open = true;
  },
  close(this: HTMLDialogElement) {
    this.open = false;
  },
});
let host: HTMLDivElement;
let root: Root;
let server: ReturnType<typeof fakeRates>;
const saved = vi.fn<(b: FirmRateBook) => void>();

const settle = () =>
  act(async () => {
    for (let i = 0; i < 12; i += 1)
      await new Promise((ok) => setTimeout(ok, process.env.ROOM_SERVICE_RECORD ? 25 : 0));
  });
const plain = (el: Element | null) => (el?.textContent ?? '').replace(/\u00a0/g, ' ');
const text = () => plain(host);
const field = <T extends HTMLElement>(label: RegExp) => {
  const l = [...host.querySelectorAll('label')].find((x) => label.test(x.textContent ?? ''));
  const el =
    l && (l.htmlFor ? host.querySelector<T>(`[id="${l.htmlFor}"]`) : l.querySelector<T>('input'));
  if (!el) throw new Error(`No field ${String(label)} in ${text()}`);
  return el;
};
const set = (el: HTMLInputElement | HTMLSelectElement, value: string) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  });
};
const type = async (label: RegExp, value: string) => {
  const el = field<HTMLInputElement>(label);
  act(() => el.focus());
  set(el, value);
  act(() => el.blur());
  await settle();
};
const pick = async (label: RegExp, value: string) => {
  set(field<HTMLSelectElement>(label), value);
  await settle();
};
const tick = async (label: RegExp) => {
  act(() => field<HTMLInputElement>(label).click());
  await settle();
};
const press = async (name: RegExp) => {
  const b = [...host.querySelectorAll('button')].find((x) => name.test(x.textContent ?? ''));
  if (!b) throw new Error(`No button ${String(name)}`);
  act(() => b.click());
  await settle();
};
const counts = () =>
  [...host.querySelectorAll('[data-testid=rate-counts] dd')].map((d) => Number(d.textContent));
const load = async (csv = EXAMPLE_CSV, name = 'rates.csv') => {
  const input = host.querySelector<HTMLInputElement>('input[type=file]')!;
  const file = new File([csv], name);
  // jsdom has no arrayBuffer on a File.
  Object.assign(file, {
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(csv).buffer),
  });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  act(() => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
};
const draw = (next = 1) =>
  act(() => root.render(<RateFile key={next} api={server.api} next={next} onSaved={saved} />));

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  server = fakeRates();
  saved.mockClear();
  draw();
});
afterAll(() => reader.keep());
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('loading a rate file', () => {
  it('shows every doubtful row, and saves nothing by itself', async () => {
    await load();
    // "mtr" may be a running or a square metre, so it is asked.
    expect(counts()).toEqual([4, 3, 2, 0]);
    const doubts = host.querySelector('[data-testid=rate-doubts]')!.textContent;
    for (const name of ['Drawer unit', 'Edge band', 'Handle', 'Profile light', 'Total'])
      expect(doubts).toContain(name);
    expect(plain(host.querySelector('[data-testid=rate-ready]'))).toContain('Rs 1,100.00');
    expect(text()).toContain('4 rates will be saved, and 5 rows will stay out');
    expect(server.books).toHaveLength(0);
  });

  it('shows every note of the file, whole, beside the tick, and lets a person point to the rate', async () => {
    const note = `${'Old list. '.repeat(14)}Add 12% to every rate below`;
    await load(
      `${note},,\nItem,Unit,Charges (Rs),GST %\nWardrobe,sq ft,1450,18\nLoft,sq ft,900,18\n`,
    );
    expect(counts()[0]).toBe(0);
    await pick(/^Item$/, '0');
    await pick(/^Rate in rupees$/, '2');
    await pick(/^Unit$/, '1');
    await pick(/^GST( |$|%)/, '3');
    expect(plain(host.querySelector('[data-testid=rate-notes]'))).toContain(`Row 1: ${note}`);
    await pick(/Is GST in these rates/, 'false');
    expect(counts()[0]).toBe(0);
    await tick(/are today's rates in rupees/);
    expect(counts()[0]).toBe(2);
    expect(host.querySelector('[data-testid=rate-notes]')).not.toBeNull();
  });
  it('takes an answer for a row, and takes it back', async () => {
    await load();
    await type(/Rate in rupees for row 6/, '4,500');
    await pick(/Unit for row 8/, 'set');
    expect(counts()).toEqual([6, 2, 1, 0]);
    expect(server.asked.at(-1)!.decisions).toEqual([
      { row: 6, rate_paise: 450_000 },
      { row: 8, unit: 'set' },
    ]);
    // An answered row stays where it was, so the answer can be changed.
    await pick(/Unit for row 8/, '');
    expect(counts()).toEqual([5, 3, 1, 0]);
    await tick(/Leave row 10 out/);
    expect(counts()[3]).toBe(1);
    await type(/Rate in rupees for row 9/, 'about 400');
    expect(text()).toContain('Type an amount in rupees');
  });

  it('shows an answer at once, sends it once, and takes it back when the server does not', async () => {
    await load();
    await type(/Rate in rupees for row 6/, '4,500');
    const sent = server.asked.length;
    const box = field<HTMLInputElement>(/Rate in rupees for row 6/);
    act(() => box.focus());
    act(() => box.blur());
    await settle();
    expect(server.asked).toHaveLength(sent);
    const leave = field<HTMLInputElement>(/Leave row 10 out/);
    act(() => leave.click());
    expect([leave.checked, leave.disabled]).toEqual([true, false]);
    await settle();
    vi.spyOn(server.api, 'check').mockResolvedValueOnce({
      ok: false,
      status: 500,
      code: 'INTERNAL',
      details: {},
    });
    await tick(/Leave row 10 out/);
    expect(leave.checked).toBe(true);
    expect(host.querySelector('[role=alert]')).not.toBeNull();
  });

  it('asks for the days, then saves the version as it was shown', async () => {
    await load();
    await press(/Save 4 rates/);
    expect(text()).toContain('Name these rates');
    await type(/^Name$/, 'Gurugram rates');
    await press(/Save 4 rates/);
    expect(text()).toContain('first and the last day');
    await type(/Last day/, '2099-12-31');
    await press(/Save 4 rates/);
    expect(text()).toContain('Read the rows that are ready, then tick the box');
    expect(saved).not.toHaveBeenCalled();
    await tick(/I have read the 4 rows/);
    await press(/Save 4 rates/);
    expect(saved).toHaveBeenCalledOnce();
    expect(saved.mock.calls[0]![0]).toMatchObject({ version: 1, rates: 4, left_out: 5 });
  });

  it('saves no row that was not on the page, or that changed after it was read', async () => {
    const rows = Array.from(
      { length: 45 },
      (_, i) => `Shelf type ${i + 11},sq ft,${900 + i},18,No`,
    );
    await load(`Item,Unit,Rate,GST %,GST included\n${rows.join('\n')}`);
    expect(counts()).toEqual([45, 0, 0, 0]);
    // Five of them wait behind "Show more": there is nothing to tick until they are shown.
    expect(text()).toContain('5 ready rows above cannot be seen yet');
    expect(text()).not.toContain('I have read');
    await press(/Show every ready row/);
    expect(host.querySelectorAll('[data-testid=rate-ready] tbody tr')).toHaveLength(45);
    await tick(/I have read the 45 rows/);
    expect(field<HTMLInputElement>(/I have read/).checked).toBe(true);
    // An answer that adds a row, or changes one, asks for the reading again.
    await load();
    await tick(/I have read the 4 rows/);
    await type(/Rate in rupees for row 6/, '4,500');
    expect(field<HTMLInputElement>(/I have read the 5 rows/).checked).toBe(false);
  });

  it('asks what the file does not say, and shows what a changed rate was', async () => {
    await load('Work,Unit,Rate\nHinged wardrobe,sq ft,1450');
    expect(counts()).toEqual([0, 1, 0, 0]);
    await type(/^GST percent$/, '18');
    await pick(/^Is GST in these rates/, 'false');
    expect(counts()).toEqual([1, 0, 0, 0]);
    await type(/^Name$/, 'A');
    await type(/Last day/, '2099-12-31');
    await tick(/I have read the 1 row/);
    await press(/Save 1 rate/);
    draw(2);
    await load('Work,Unit,Rate,GST\nHinged wardrobe,sq ft,14500,18');
    await pick(/^Is GST in these rates/, 'false');
    expect(text()).toContain('It was Rs 1,450.00 in the version used now');
    await tick(/The new rate is right \(row 2\)/);
    expect(counts()).toEqual([1, 0, 0, 0]);
  });

  it('says plainly why a file cannot be read', async () => {
    await load('x', 'rates.pdf');
    expect(host.querySelector('[role=alert]')!.textContent).toContain('CSV and Excel');
    expect(
      rateFileProblem({ ok: false, status: 413, code: 'PAYLOAD_TOO_LARGE', details: {} }),
    ).toContain('over 1 MB');
  });
});

describe('one version', () => {
  it('shows its rates, and withdraws only after asking', async () => {
    await load();
    await type(/^Name$/, 'Gurugram rates');
    await type(/Last day/, '2099-12-31');
    await tick(/I have read the 4 rows/);
    await press(/Save 4 rates/);
    const again = vi.fn();
    const show = async () => {
      const r = await server.api.get(1);
      if (r.ok) act(() => root.render(<RateBook book={r.data} api={server.api} again={again} />));
      await settle();
    };
    await show();
    await press(/Withdraw this version/);
    expect(server.books[0]!.withdrawn).toBe(false);
    await press(/^Withdraw it$/);
    expect(server.books[0]!.withdrawn).toBe(true);
  });
});

it('reads typed rupees as whole paise and nothing else', () => {
  expect(['1,450', '₹ 1450.5', '0.07', '1.234', '-5', '0', 'abc', ''].map(paiseOf)).toEqual([
    145_000,
    145_050,
    7,
    null,
    null,
    null,
    null,
    null,
  ]);
});
