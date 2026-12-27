// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';
import { BeforeAfter, BEFORE_AFTER_STEP } from './BeforeAfter';
import { DesignCanvas } from './DesignCanvas';
import { WS } from './workspace-copy';

/** AHS-P06.4: the before and after viewer. Image links are TEST FIXTURES; nothing is fetched. */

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

const range = () => host.querySelector<HTMLInputElement>('input[type="range"]')!;
const after = () => host.querySelector<HTMLImageElement>('img[data-compare="after"]')!;
const button = (label: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === label)!;
const key = (k: string) =>
  act(() => {
    range().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  });
const click = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

describe('BeforeAfter', () => {
  const show = () =>
    act(() =>
      root.render(<BeforeAfter before="/before.png" after="/after.png" afterAlt="Concept 1" />),
    );

  it('moves the divider in 5 percent steps with the arrow keys, Home and End', () => {
    show();
    expect(BEFORE_AFTER_STEP).toBe(5);
    expect(range().value).toBe('50');
    expect(range().step).toBe('5');
    key('ArrowRight');
    expect(range().value).toBe('55');
    key('ArrowUp');
    expect(range().value).toBe('60');
    key('ArrowLeft');
    key('ArrowDown');
    key('ArrowLeft');
    expect(range().value).toBe('45');
    expect(after().style.clipPath).toBe('inset(0 0 0 45%)');
    key('End');
    expect(range().value).toBe('100');
    key('ArrowRight');
    expect(range().value).toBe('100');
    key('Home');
    expect(range().value).toBe('0');
    key('ArrowLeft');
    expect(range().value).toBe('0');
    expect(range().getAttribute('aria-valuetext')).toBe('Before 0%, After 100%');
  });

  it('"Show original" and "Show idea" move the divider without dragging', () => {
    show();
    const original = button(WS['ws.compare.show_original']);
    const idea = button(WS['ws.compare.show_idea']);
    expect(original.getAttribute('aria-pressed')).toBe('false');
    click(original);
    expect(range().value).toBe('100');
    expect(after().style.clipPath).toBe('inset(0 0 0 100%)');
    expect(original.getAttribute('aria-pressed')).toBe('true');
    click(idea);
    expect(range().value).toBe('0');
    expect(after().style.clipPath).toBe('inset(0 0 0 0%)');
    expect(idea.getAttribute('aria-pressed')).toBe('true');
    expect(original.getAttribute('aria-pressed')).toBe('false');
  });

  it('keeps the "Tatva AI visual idea" label visible whatever the divider shows', () => {
    show();
    const label = () => host.querySelector('[data-idea-label]');
    expect(label()?.textContent).toBe('Tatva AI visual idea');
    click(button(WS['ws.compare.show_original']));
    expect(label()?.textContent).toBe('Tatva AI visual idea');
    expect(label()?.hasAttribute('hidden')).toBe(false);
  });

  it('declares no animation (reduced motion needs no special case)', () => {
    show();
    for (const el of host.querySelectorAll<HTMLElement>('*')) {
      expect(el.style.transition).toBe('');
      expect(el.style.animation).toBe('');
    }
  });

  it('has no serious accessibility violations', async () => {
    show();
    expect(await seriousViolations(host)).toEqual([]);
  });
});

describe('DesignCanvas with and without the photo tools switch', () => {
  const image = { src: '/after.png', alt: 'Concept 1', ai: 'ai_image' as const };

  it('switch off: compare is the plain slider, unchanged', () => {
    act(() => root.render(<DesignCanvas image={image} before="/before.png" compare />));
    expect(host.querySelector('[data-before-after]')).toBeNull();
    expect(host.querySelector('[data-idea-label]')).toBeNull();
    expect(range().step).toBe('1');
  });

  it('switch on: compare is the BeforeAfter viewer', () => {
    act(() => root.render(<DesignCanvas image={image} before="/before.png" compare beforeAfter />));
    expect(host.querySelector('[data-before-after]')).not.toBeNull();
    expect(range().step).toBe('5');
  });

  it("switch on: the member's own photo never gets the viewer", () => {
    act(() =>
      root.render(
        <DesignCanvas image={{ ...image, ai: null }} before="/before.png" compare beforeAfter />,
      ),
    );
    expect(host.querySelector('[data-before-after]')).toBeNull();
  });

  // AI-Q10 (AI-05 AC-9, AI-06 AC-9, AI-08 AC-7): new pictures and edited versions, compared or not.
  it('says "Tatva AI concept, not measured" on every made picture and never on a photo', () => {
    const LABEL = 'Tatva AI concept, not measured';
    for (const ai of ['ai_image', 'ai_edit', null] as const)
      for (const compare of [false, true]) {
        act(() =>
          root.render(
            <DesignCanvas image={{ ...image, ai }} before="/before.png" compare={compare} />,
          ),
        );
        expect(host.textContent.includes(LABEL), `${ai} ${compare}`).toBe(ai !== null);
        // UX-03 FR-4: the shared label, icon and words, not a line of this screen's own.
        const label = host.querySelector('[data-honesty-kind="ai_concept"]');
        expect(Boolean(label?.querySelector('svg')), `${ai} ${compare}`).toBe(ai !== null);
      }
  });
});
