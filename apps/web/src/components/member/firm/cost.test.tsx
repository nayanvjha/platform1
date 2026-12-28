// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CostView } from './CostPage';
import { fakeCost } from './testing/fake-cost';

/** The screen. Every rate here is made up. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
let server: ReturnType<typeof fakeCost>;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i += 1) await new Promise((done) => setTimeout(done, 0));
  });
const text = () => (host.textContent ?? '').replace(/\u00a0/g, ' ');
const total = () => host.querySelector('[data-testid=cost-total]')!.textContent;
const buttons = (name: RegExp) =>
  [...host.querySelectorAll('button')].filter((b) =>
    name.test(b.getAttribute('aria-label') ?? b.textContent ?? ''),
  );
const press = async (name: RegExp) => {
  const [b] = buttons(name);
  if (!b) throw new Error(`No button ${String(name)}`);
  act(() => b.click());
  await settle();
};
const set = async (el: HTMLInputElement | HTMLSelectElement, value: string) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(
      new Event(proto === HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  });
  await settle();
};
const rate = () => host.querySelector<HTMLInputElement>('form input[inputmode=decimal]')!;
const scope = async (name: RegExp) => {
  const l = [...host.querySelectorAll('form label')].find((x) => name.test(x.textContent ?? ''))!;
  act(() => l.querySelector('input')!.click());
  await settle();
};
const draw = (write = true, over = {}) => {
  server = fakeCost(over);
  act(() =>
    root.render(
      <CostView key={Math.random()} api={server.api} first={server.read()} write={write} />,
    ),
  );
};

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

window.scrollTo = () => {};

describe('the cost sheet', () => {
  it('shows the total, what is left of the budget, and what is not in the price', () => {
    draw();
    expect(total()).toContain('33,630');
    expect(text()).toContain('16,370 left of the client’s');
    expect(text()).toContain('3 lines on example rates');
    expect(text()).toContain('1 line without a rate');
    expect(text()).toContain('Wardrobe: screws, cams and dowels');
    expect(text()).toContain('Curtains');
    expect(host.querySelectorAll('.tv-btn-primary, [class*=primary]')).toHaveLength(0);
  });

  it('saves a rate for this project only, unless all work is chosen', async () => {
    draw();
    await press(/^Change the rate of Handles and pulls, Wardrobe/);
    expect(text()).toContain('It is used on 2 lines of this design.');
    await set(rate(), 'cheap');
    await press(/^Save the rate/);
    expect(text()).toContain('Type the rate in rupees');
    expect(server.calls).toHaveLength(0);
    await set(rate(), '1,20.50');
    await press(/^Save the rate/);
    expect(server.calls[0]).toEqual({
      version: 1,
      rate_key: 'handles and pulls|nos',
      scope: 'project',
      rate_paise: 12_050,
      was_paise: 15_000,
    });
    expect(text()).toContain('Your rate for this project, Asha Fixture');
    expect(text()).toContain('1 line on example rates');
    expect(text()).toContain('your rate is saved');

    await press(/^Add the rate of Mirror/);
    await scope(/All work of the firm/);
    await set(rate(), '900');
    await press(/^Save the rate/);
    expect(server.calls[1]).toMatchObject({ scope: 'firm', rate_paise: 90_000, was_paise: null });
    expect(text()).not.toContain('without a rate');
  });

  it('takes one amount for the small parts of a piece, and no longer lists them as left out', async () => {
    draw();
    const before = total();
    await press(/^Add the amount of Small parts/);
    expect(text()).toContain('Your price for them on this job in rupees');
    expect(text()).not.toContain('All work of the firm');
    await set(rate(), '2,500');
    await press(/^Save the amount/);
    expect(server.calls[0]).toMatchObject({
      rate_key: 'small parts the plan does not count|lot',
      scope: 'project',
      rate_paise: 250_000,
      was_paise: null,
    });
    expect(total()).not.toBe(before);
    expect(text()).toContain('your amount is saved');
    expect(text()).not.toContain('Wardrobe: screws, cams and dowels');
    await press(/^Change the amount of Small parts/);
    await press(/^Take it away/);
    expect(total()).toBe(before);
    expect(text()).toContain('Wardrobe: screws, cams and dowels');
  });

  it('takes a rate away again and is back at the example, marked as one', async () => {
    draw();
    const before = total();
    await press(/^Change the rate of BWP/);
    await set(rate(), '100');
    await press(/^Save the rate/);
    expect(total()).not.toBe(before);
    await press(/^Change the rate of BWP/);
    expect(rate().value).toBe('100');
    await press(/^Take my rate away/);
    expect(server.calls[1]).toMatchObject({ rate_paise: null, scope: 'project' });
    expect(total()).toBe(before);
  });

  it('shows the rate a colleague has just set, and says so', async () => {
    draw();
    await press(/^Change the rate of BWP/);
    await set(rate(), '100');
    server.rates.set('bwp plywood 18 mm|sq_ft', { scope: 'firm', paise: 14_000 });
    server.failNext(409, 'DESIGN_VERSION_CONFLICT', 'rate_changed');
    await press(/^Save the rate/);
    expect(host.querySelector('[role=alert]')!.textContent).toContain('just changed this rate');
    expect(text()).toContain('140.00');
  });

  it('gives no way to change anything to who may only look, or on an earlier version', async () => {
    draw(false);
    expect(buttons(/the rate of/)).toHaveLength(0);
    expect(text()).not.toContain('Put in your own');
    await set(host.querySelector<HTMLSelectElement>('section select')!, 'board mr_ply');
    expect(text()).toContain('10,620 less');
    expect(buttons(/new version/)).toHaveLength(0);
    draw(true, { newest: false, versions: 2 });
    expect(buttons(/the rate of/)).toHaveLength(0);
    expect(text()).toContain('It keeps the rates it had');
    expect(text()).not.toContain('Try another material');
  });
});

describe('another material on the sheet', () => {
  it('says what changes, what stays and what is not known, and then makes a version', async () => {
    draw();
    await set(host.querySelector<HTMLSelectElement>('section select')!, 'board mr_ply');
    for (const said of [
      '10,620 less',
      'MR plywood 18 mm',
      'All sizes stay as drawn',
      'How many full sheets to buy',
    ])
      // prettier-ignore
      expect(text()).toContain(said);
    expect(server.calls).toHaveLength(0);
    await press(/^Make it a new version/);
    expect(server.calls).toEqual([[1, { kind: 'board', id: 'mr_ply' }, 2_301_000]]);
    expect(text()).toContain('Made as version 2. Version 1 is kept.');
  });

  it('never shows a difference while a rate is missing', async () => {
    draw();
    await set(host.querySelector<HTMLSelectElement>('section select')!, 'board hdhmr');
    expect(text()).toContain('The difference is not known, because a rate is missing');
    expect(host.querySelector('[data-testid=swap-difference]')!.textContent).not.toMatch(/\d/);
  });
});
