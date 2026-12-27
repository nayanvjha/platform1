import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Combobox, COMBOBOX_DEBOUNCE_MS, COMBOBOX_SLOW_MS, type ComboboxOption } from './Combobox';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LIVING: ComboboxOption[] = [
  { id: 'room:living', label: 'Living room' },
  { id: 'style:living-coral', label: 'Living coral' },
  { id: 'feature:living-wall', label: 'Living wall' },
];
const load = vi.fn<(t: string, s: AbortSignal) => Promise<readonly ComboboxOption[]>>();
const submitted = vi.fn<(q: string) => void>();

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  load.mockReset().mockResolvedValue(LIVING);
  submitted.mockReset();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const ui = (): ReactElement => (
  <form
    onSubmit={(e) => {
      e.preventDefault();
      submitted(new FormData(e.currentTarget).get('q') as string);
    }}
  >
    <label htmlFor="q">Search</label>
    <Combobox
      id="q"
      name="q"
      listLabel="Suggestions"
      countLabel={(n) => `${n} suggestions`}
      load={load}
    />
    <button type="submit">Search</button>
  </form>
);
const show = () => act(() => root.render(ui()));
const input = () => host.querySelector('input')!;
const options = () => [...host.querySelectorAll<HTMLElement>('[role=option]')];
const marked = () => options().find((o) => o.getAttribute('aria-selected') === 'true')?.textContent;
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
async function type(text: string, wait = COMBOBOX_DEBOUNCE_MS) {
  act(() => {
    // Past React's own value tracking, as a real key press goes.
    Reflect.set(HTMLInputElement.prototype, 'value', text, input());
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
  if (wait) await advance(wait);
}
function key(k: string, init: KeyboardEventInit = {}) {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  act(() => {
    input().dispatchEvent(e);
  });
  return e;
}

describe('Combobox (SMC-07)', () => {
  it('is an ordinary input before the script runs', () => {
    const html = renderToStaticMarkup(ui());
    expect(html).toContain('name="q"');
    expect(html).not.toMatch(/role=|aria-expanded|aria-controls/);
  });

  it('asks once, after a pause, for two letters or more', async () => {
    show();
    await type('l');
    expect(load).not.toHaveBeenCalled();
    await type('li', 50);
    await type('liv');
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0]![0]).toBe('liv');
    expect(options().map((o) => o.textContent)).toEqual(LIVING.map((o) => o.label));
    expect(input().getAttribute('role')).toBe('combobox');
    expect(input().getAttribute('aria-expanded')).toBe('true');
    const list = host.querySelector('[role=listbox]')!;
    expect(input().getAttribute('aria-controls')).toBe(list.id);
    expect(list.getAttribute('aria-label')).toBe('Suggestions');
    expect(host.querySelector('[role=status]')!.textContent).toBe('3 suggestions');
    expect(options()[1]!.getAttribute('aria-posinset')).toBe('2');
    expect(options()[1]!.getAttribute('aria-setsize')).toBe('3');
  });

  it('arrows, Home and End move the marked option; Enter takes it and sends the form', async () => {
    show();
    await type('liv');
    // Nothing is marked until asked: Enter would send what was typed.
    expect(input().hasAttribute('aria-activedescendant')).toBe(false);
    expect(key('Home').defaultPrevented).toBe(false);
    key('ArrowDown');
    expect(marked()).toBe('Living room');
    expect(input().getAttribute('aria-activedescendant')).toBe(options()[0]!.id);
    key('ArrowUp');
    expect(marked()).toBe('Living wall');
    key('ArrowDown');
    expect(marked()).toBe('Living room');
    key('End');
    expect(marked()).toBe('Living wall');
    key('Home');
    key('ArrowDown');
    expect(marked()).toBe('Living coral');
    expect(key('Enter').defaultPrevented).toBe(true);
    expect(submitted).toHaveBeenCalledExactlyOnceWith('Living coral');
    expect(options()).toEqual([]);
  });

  it('Enter with nothing marked leaves the form to send the typed words', async () => {
    show();
    await type('liv');
    expect(key('Enter').defaultPrevented).toBe(false);
    expect(options()).toEqual([]);
    expect(input().value).toBe('liv');
  });

  it('Enter before the answer arrives: a late answer does not open the list', async () => {
    show();
    let answer!: (o: ComboboxOption[]) => void;
    load.mockImplementation(() => new Promise((r) => (answer = r)));
    await type('liv');
    key('Enter');
    await act(async () => {
      answer(LIVING);
      await Promise.resolve();
    });
    expect(options()).toEqual([]);
  });

  it('Escape closes the list and keeps the words; leaving the box closes it too', async () => {
    show();
    await type('liv');
    key('ArrowDown');
    expect(key('Escape').defaultPrevented).toBe(true);
    expect(options()).toEqual([]);
    expect(input().value).toBe('liv');
    expect(input().getAttribute('aria-expanded')).toBe('false');
    // Closed, Escape is the browser's again.
    expect(key('Escape').defaultPrevented).toBe(false);
    await type('livi');
    expect(options()).toHaveLength(3);
    act(() => {
      input().dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(options()).toEqual([]);
  });

  it('a press takes an option without moving focus out of the box', async () => {
    show();
    await type('liv');
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    act(() => {
      options()[2]!.dispatchEvent(down);
    });
    expect(down.defaultPrevented).toBe(true);
    act(() => options()[2]!.click());
    expect(submitted).toHaveBeenCalledExactlyOnceWith('Living wall');
  });

  it('keys of an input method are never taken', async () => {
    show();
    await type('liv');
    key('ArrowDown');
    expect(key('Enter', { isComposing: true }).defaultPrevented).toBe(false);
    expect(submitted).not.toHaveBeenCalled();
  });

  it('the newest question wins, whatever order the answers come in', async () => {
    show();
    const answers: ((o: ComboboxOption[]) => void)[] = [];
    load.mockImplementation(() => new Promise((r) => answers.push(r)));
    await type('liv');
    const first = load.mock.calls[0]![1];
    await type('kit');
    expect(first.aborted).toBe(true);
    await act(async () => {
      answers[1]!([{ id: 'room:kitchen', label: 'Kitchen' }]);
      answers[0]!(LIVING);
      await Promise.resolve();
    });
    expect(options().map((o) => o.textContent)).toEqual(['Kitchen']);
  });

  it('shows a placeholder row only when the answer is slow, and nothing for none or a failure', async () => {
    show();
    const panel = () => host.querySelector('[data-testid=combobox-panel]');
    let fail!: (e: Error) => void;
    load.mockImplementation(() => new Promise((_, r) => (fail = r)));
    await type('liv');
    expect(panel()).toBeNull();
    await advance(COMBOBOX_SLOW_MS);
    expect(host.querySelector('[data-testid=combobox-waiting]')).not.toBeNull();
    await act(async () => {
      fail(new Error('offline'));
      await Promise.resolve();
    });
    expect(panel()).toBeNull();
    load.mockResolvedValue([]);
    await type('zzz');
    await advance(COMBOBOX_SLOW_MS);
    expect(panel()).toBeNull();
    expect(host.querySelector('[role=status]')!.textContent).toBe('');
  });

  it('groups options under their names, which are never options, and can act on one itself', async () => {
    const onTake = vi.fn((o: ComboboxOption) => o.id === 'city:pune');
    act(() =>
      root.render(
        <form onSubmit={() => submitted('sent')}>
          <Combobox
            id="q"
            name="q"
            listLabel="Suggestions"
            countLabel={(n) => `${n} suggestions`}
            load={load}
            onTake={onTake}
          />
        </form>,
      ),
    );
    load.mockResolvedValue([
      { id: 'room:pooja', label: 'Pooja room', group: 'Rooms' },
      { id: 'room:powder', label: 'Powder room', group: 'Rooms' },
      { id: 'city:pune', label: 'Pune', group: 'Cities' },
    ]);
    await type('po');
    const names = [...host.querySelectorAll('li[role=presentation]')].map((g) => g.textContent);
    expect(names).toEqual(['Rooms', 'Cities']);
    expect(options()).toHaveLength(3);
    expect(options()[2]!.getAttribute('aria-label')).toBe('Pune, Cities');
    key('ArrowUp');
    expect(key('Enter').defaultPrevented).toBe(true);
    expect(onTake).toHaveBeenCalledTimes(1);
    expect(submitted).not.toHaveBeenCalled();
    expect(options()).toEqual([]);
  });
});
