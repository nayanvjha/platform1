// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OutsideMarkNote } from './OutsideMarkNote';
import { WS } from './workspace-copy';

/** AHS-P06.7: the outside-the-mark line of a finished edit (icon plus words, never colour alone). */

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
});

describe('OutsideMarkNote', () => {
  it('says unchanged with an icon when the check passed', () => {
    act(() => root.render(<OutsideMarkNote mark="unchanged" />));
    const el = host.querySelector('[data-outside-mark="unchanged"]')!;
    expect(el.textContent).toContain(WS['ws.edit.outside_unchanged']);
    expect(el.querySelector('svg')).not.toBeNull();
  });

  it('says what happened in words when the provider repainted outside the mark', () => {
    act(() => root.render(<OutsideMarkNote mark="repainted" />));
    const el = host.querySelector('[data-outside-mark="repainted"]')!;
    expect(el.textContent).toContain('Try again or keep it.');
    expect(el.textContent).toContain('Tatva AI');
    expect(el.querySelector('svg')).not.toBeNull();
  });

  it('renders nothing without a result (switch off or check not run)', () => {
    act(() => root.render(<OutsideMarkNote mark={undefined} />));
    expect(host.innerHTML).toBe('');
  });

  it('the copy has no em dash', () => {
    for (const k of ['ws.edit.outside_unchanged', 'ws.edit.outside_repainted'] as const)
      expect(WS[k]).not.toMatch(/—/);
  });
});
