// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NARROW_QUERY, WorkspaceShell } from './WorkspaceShell';

/**
 * Closing a drawer gives focus back to its opener at once. A deferred focus() ran after the next
 * key press or focus move and pulled a keyboard user back to the opener.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function show(narrow: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: narrow && query === NARROW_QUERY,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  act(() =>
    root.render(
      <WorkspaceShell
        title="Room"
        settings={<input />}
        generate={null}
        canvas={null}
        context={<button type="button">Version 1</button>}
      />,
    ),
  );
}

const toggle = (controls: string) =>
  host.querySelector<HTMLButtonElement>(`button[aria-controls="${controls}"]`)!;

/** Run `close` and read the focused element before any timer or later task can run. */
function focusRightAfter(close: () => void): Element | null {
  let focused: Element | null = null;
  act(() => {
    close();
    focused = document.activeElement;
  });
  return focused;
}

const escape = () =>
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

describe('WorkspaceShell drawers: focus returns to the opener', () => {
  for (const controls of ['ws-context', 'ws-settings']) {
    it(`Escape on a narrow screen, ${controls}`, () => {
      show(true);
      act(() => toggle(controls).click());
      expect(document.activeElement).not.toBe(toggle(controls));
      expect(focusRightAfter(escape)).toBe(toggle(controls));
    });
  }

  it('finds the rail button again when opening the panel had removed it (1024 to 1279 px)', () => {
    show(false);
    act(() => toggle('ws-context').click());
    expect(focusRightAfter(escape)).toBe(toggle('ws-context'));
  });
});
