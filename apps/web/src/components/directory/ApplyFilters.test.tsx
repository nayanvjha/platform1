// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** HZ-06 section 6: the filter button's live count. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const countFilters = vi.fn<(form: FormData) => Promise<number | null>>();
vi.mock('@/app/site/professionals/actions', () => ({
  countFilters: (form: FormData) => countFilters(form),
}));
const { ApplyFilters } = await import('./ApplyFilters');

let box: HTMLElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  countFilters.mockReset();
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  act(() =>
    root.render(
      <form>
        <input name="pincode" aria-label="Pincode" />
        <ApplyFilters applied="" initial={5} />
      </form>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.useRealTimers();
});
const words = () => box.querySelector('button')!.textContent;
const type = (value: string) =>
  act(() => {
    const input = box.querySelector('input')!;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('ApplyFilters', () => {
  it('starts from the list on the page and works without script', () => {
    expect(words()).toBe('Show 5 professionals');
    expect(renderToStaticMarkup(<ApplyFilters applied="" initial={null} />)).toContain(
      '<button type="submit"',
    );
  });

  it('asks once for a burst of changes and says the new count', async () => {
    countFilters.mockResolvedValue(1);
    type('1');
    type('12');
    expect(words()).toBe('Show professionals');
    await wait(400);
    expect(countFilters).toHaveBeenCalledTimes(1);
    expect(countFilters.mock.calls[0]![0].get('pincode')).toBe('12');
    expect(words()).toBe('Show 1 professional');
    expect(box.querySelector('[role=status]')!.textContent).toBe('1 professional matches.');
  });

  it('says when nobody matches, and stays usable', async () => {
    countFilters.mockResolvedValue(0);
    type('1');
    await wait(400);
    expect(words()).toBe('No matches. See what to change');
    expect(box.querySelector('button')!.disabled).toBe(false);
  });

  it('drops an answer to older choices, and a failed count says the plain words', async () => {
    let late: (n: number) => void = () => {};
    countFilters.mockImplementationOnce(() => new Promise((r) => (late = r)));
    type('1');
    await wait(400);
    countFilters.mockRejectedValueOnce(new Error('offline'));
    type('2');
    await act(async () => {
      late(99);
      await Promise.resolve();
    });
    expect(words()).toBe('Show professionals');
    await wait(400);
    expect(words()).toBe('Show professionals');
  });
});
