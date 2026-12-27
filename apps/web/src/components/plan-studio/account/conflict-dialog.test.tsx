// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictDialog } from './ConflictDialog';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const none = () => Promise.resolve();
const open = (keepMine: () => Promise<void> = none) => {
  act(() => root.render(<ConflictDialog onKeepMine={keepMine} onTakeTheirs={none} />));
  const [keep, take] = [...host.querySelectorAll('button')];
  return { keep: keep!, take: take! };
};
/** jsdom does not move the focus on Tab: true when the dialog moved it itself. */
const tab = (shiftKey = false) => {
  const e = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
  act(() => void document.activeElement!.dispatchEvent(e));
  return e.defaultPrevented;
};

describe('the choice between two versions of a design, by keyboard (QA-07 FR-9)', () => {
  it('keeps Tab inside, both ways', () => {
    const { keep, take } = open();
    expect(document.activeElement).toBe(keep);
    expect(tab()).toBe(false);
    expect(tab(true)).toBe(true);
    expect(document.activeElement).toBe(take);
    expect(tab()).toBe(true);
    expect(document.activeElement).toBe(keep);
  });

  it('holds the focus while the choice is saved, and gives it back when that ends', async () => {
    let end = () => {};
    const { keep } = open(() => new Promise<void>((done) => (end = done)));
    act(() => keep.click());
    expect(document.activeElement).toBe(host.querySelector('[role="alertdialog"]'));
    expect(tab()).toBe(true);
    await act(() => {
      end();
      return Promise.resolve();
    });
    expect(document.activeElement).toBe(keep);
  });
});
