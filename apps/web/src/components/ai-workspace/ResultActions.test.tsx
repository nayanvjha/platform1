// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';
import { ResultActions } from './ResultActions';
import { WS } from './workspace-copy';

/** AHS-P06.4: the web result actions. The handlers are TEST FIXTURES; nothing is sent. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const action = (name: string) =>
  host.querySelector<HTMLButtonElement>(`[data-result-action="${name}"]`);
const click = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

describe('ResultActions', () => {
  it('offers Save, Continue from this and Redo with changes, each calling its handler', () => {
    const onSave = vi.fn();
    const onContinue = vi.fn();
    const onRedo = vi.fn();
    act(() =>
      root.render(
        <ResultActions
          saved={false}
          disabled={false}
          onSave={onSave}
          onContinue={onContinue}
          onRedo={onRedo}
        />,
      ),
    );
    expect(action('save')?.textContent).toBe(WS['ws.result.save']);
    expect(action('continue')?.textContent).toBe('Continue from this');
    expect(action('redo')?.textContent).toBe('Redo with changes');
    click(action('save')!);
    click(action('continue')!);
    click(action('redo')!);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onRedo).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe(
      WS['ws.result.actions'],
    );
  });

  it('says Saved once kept, with no Save button', () => {
    act(() =>
      root.render(
        <ResultActions saved disabled={false} onSave={vi.fn()} onContinue={null} onRedo={null} />,
      ),
    );
    expect(host.querySelector('[data-result-saved]')?.textContent).toBe('Saved');
    expect(action('save')).toBeNull();
  });

  it('leaves out an action the screen cannot offer, never a dead button', () => {
    act(() =>
      root.render(
        <ResultActions
          saved={false}
          disabled={false}
          onSave={null}
          onContinue={null}
          onRedo={null}
        />,
      ),
    );
    expect(host.querySelectorAll('button')).toHaveLength(0);
  });

  it('offline: every action is disabled', () => {
    act(() =>
      root.render(
        <ResultActions
          saved={false}
          disabled
          onSave={vi.fn()}
          onContinue={vi.fn()}
          onRedo={vi.fn()}
        />,
      ),
    );
    // The kit Button stays focusable and says aria-disabled; the plain buttons are disabled.
    for (const b of host.querySelectorAll('button'))
      expect(b.disabled || b.getAttribute('aria-disabled') === 'true').toBe(true);
  });

  it('has no serious accessibility violations', async () => {
    act(() =>
      root.render(
        <ResultActions
          saved={false}
          disabled={false}
          onSave={vi.fn()}
          onContinue={vi.fn()}
          onRedo={vi.fn()}
        />,
      ),
    );
    expect(await seriousViolations(host)).toEqual([]);
  });
});
