// @vitest-environment jsdom
import type {
  FirmActualCreate,
  FirmActuals,
  QuoteCheckCreate,
  QuoteDocument,
} from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Compare } from './FirmActualsPage';
import { QuoteCheckSection } from './QuoteCheck';

/** The check of a quote and the costs beside it, on made-up figures. */
Object.assign(HTMLDialogElement.prototype, {
  showModal(this: HTMLDialogElement) {
    this.open = true;
  },
  close(this: HTMLDialogElement) {
    this.open = false;
  },
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const LINE = '00000000-0000-4000-8000-000000000001';
const money = (paise: number) => ({ paise, display: `₹${(paise / 100).toFixed(2)}` });
const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, status: 201, data });
const costs = (over: Partial<FirmActuals> = {}): FirmActuals => ({
  version: 2,
  agreed: [{ version: 2, room: null }],
  quote_number: 'NEEM/1',
  gst_included: false,
  rows: [
    {
      line_id: LINE,
      room: 'Bedroom',
      label: 'Wardrobe',
      unit: 'sq_ft',
      quoted_quantity: 96.5,
      quoted: money(17_852_500),
      actual: null,
      left: null,
      needs_reason: false,
    },
  ],
  extras: [],
  totals: {
    discount: money(0),
    quoted: money(17_852_500),
    actual: money(0),
    left: money(17_852_500),
    lines_without_cost: 1,
    without_reason: 0,
  },
  state: 'job_open',
  ...over,
});
let host: HTMLDivElement;
let root: Root;
const draw = (el: React.ReactNode) => act(() => root.render(el));
const text = () => host.textContent;
const press = (name: string) =>
  act(async () => {
    [...host.querySelectorAll('button')].find((b) => b.textContent === name)!.click();
    await Promise.resolve();
  });
const fill = (label: string, value: string) =>
  act(() => {
    const l = [...host.querySelectorAll('label')].find((x) => x.textContent === label)!;
    const el = document.getElementById(l.htmlFor) as HTMLInputElement | HTMLSelectElement;
    const of = el instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(of.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  });

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('quoted and actual cost', () => {
  it('gives no end result while the job is open or a line has no cost', () => {
    draw(<Compare api={{ add: vi.fn() }} first={costs()} write />);
    const totals = host.querySelector('[data-testid=actual-totals]')!.textContent;
    expect(totals).toContain('So far');
    expect(totals).toContain('Not known yet');
    expect(totals).toContain('not the end result');
  });

  it('writes a cost in paise with its paper, and says when a reason is wanted', async () => {
    const add = vi.fn((_v: number, _: FirmActualCreate) => ok(costs({ state: 'final' })));
    draw(<Compare api={{ add }} first={costs()} write />);
    await press('Add the cost');
    await press('Save');
    expect(add).not.toHaveBeenCalled();
    expect(host.querySelector('dialog [role=alert]')!.textContent).toContain('cost in rupees');
    fill('What it cost, in rupees', '1,90,000.50');
    expect(text()).toContain('It is different.');
    fill('Number of the paper', 'Bill 7');
    fill('Day on the paper', '2026-12-20');
    fill('Why is it different from the quote?', 'rate');
    await press('Save');
    expect(add.mock.calls[0]![1]).toMatchObject({
      line_id: LINE,
      label: null,
      quantity: 96.5,
      amount_paise: 19_000_050,
      source_ref: 'Bill 7',
      reason: 'rate',
      replaces: null,
    });
    expect(add.mock.calls[0]![0]).toBe(2);
    expect(host.querySelector('dialog')).toBeNull();
    expect(text()).toContain('The whole job');
    // With a price for each room, the end result is of one room.
    draw(<Compare key="room" api={{ add }} first={costs({ state: 'final', agreed: [{ version: 2, room: 'Bedroom' }, { version: 1, room: 'Study' }] })} write />); // prettier-ignore
    expect(text()).toContain('The whole room');
  });

  it('shows but does not change for a person who only reads prices', () => {
    draw(<Compare api={{ add: vi.fn() }} first={costs()} write={false} />);
    expect(host.querySelectorAll('button')).toHaveLength(0);
  });
});

describe('the check of a quote', () => {
  const doc = {
    version: 2,
    rooms: [{ room: 'Bedroom', lines: [{ line_id: LINE, label: 'Wardrobe' }] }],
    totals: { total: money(21_065_950) },
  } as unknown as QuoteDocument;
  const show = (check: ReturnType<typeof vi.fn>, may = true) =>
    draw(
      <QuoteCheckSection
        api={{ check: check as never }}
        doc={doc}
        checks={{ may_send: false, data: [] }}
        may={may}
        onChange={vi.fn()}
      />,
    );
  it('is never right by itself: the person has to say so', async () => {
    const check = vi.fn((_: number, __: QuoteCheckCreate) => ok({ may_send: true, data: [] }));
    show(check);
    expect(text()).toContain('Nobody has checked this quote yet');
    await press('Check this quote');
    await press('Save my check');
    expect(check).not.toHaveBeenCalled();
    act(() => host.querySelectorAll<HTMLInputElement>('input[name=right]')[1]!.click());
    await press('Save my check');
    expect(check).not.toHaveBeenCalled();
    fill('Where?', LINE);
    fill('What is wrong?', 'size');
    await press('Save my check');
    expect(check).toHaveBeenCalledExactlyOnceWith(2, {
      total_paise: 21_065_950,
      faults: [{ line_id: LINE, reason: 'size' }],
    });
  });
  it('tells a person who may not check who can', () => {
    show(vi.fn(), false);
    expect(host.querySelectorAll('button')).toHaveLength(0);
    expect(text()).toContain('An owner or a manager');
  });
});
