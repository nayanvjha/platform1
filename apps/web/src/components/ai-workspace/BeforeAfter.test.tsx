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

  describe('zoom (AI-08 FR-2)', () => {
    const frame = () => host.querySelector<HTMLElement>('[data-compare="before"]')!.parentElement!;
    const before = () => host.querySelector<HTMLImageElement>('img[data-compare="before"]')!;
    const zoomButton = (name: string) =>
      host.querySelector<HTMLButtonElement>(`[data-compare-zoom="${name}"]`)!;
    const finger = (type: string, id: number, x: number, y: number) =>
      act(() => {
        const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
        Object.defineProperty(e, 'pointerId', { value: id });
        frame().dispatchEvent(e);
      });
    beforeEach(() => {
      show();
      frame().getBoundingClientRect = () =>
        ({ left: 0, top: 0, width: 400, height: 300 }) as DOMRect;
    });

    it('two fingers zoom both pictures as one, and the divider and its cut stay in place', () => {
      finger('pointerdown', 1, 150, 150);
      finger('pointerdown', 2, 250, 150);
      expect(range().value).toBe('50');
      finger('pointermove', 2, 350, 150);
      // 100 pixels apart became 200, and the middle moved from 200 to 250.
      expect(before().style.transform).toBe('translate(12.5%, 0%) scale(2)');
      expect(after().style.transform).toBe(before().style.transform);
      expect(range().value).toBe('50');
      // 50% of the frame is 43.75% of a picture twice the size, moved 12.5% to the right.
      expect(after().style.clipPath).toBe('inset(0 0 0 43.75%)');
      finger('pointerup', 2, 350, 150);
      finger('pointermove', 1, 20, 20);
      expect(range().value).toBe('50');
      expect(before().style.transform).toBe('translate(12.5%, 0%) scale(2)');
    });

    it('while zoomed, a press on the divider moves it and a press beside it moves the pictures', () => {
      click(zoomButton('in'));
      click(zoomButton('in'));
      expect(before().style.transform).toBe('translate(0%, 0%) scale(2)');
      finger('pointerdown', 1, 60, 100);
      finger('pointermove', 1, 100, 100);
      expect(before().style.transform).toBe('translate(10%, 0%) scale(2)');
      expect(range().value).toBe('50');
      finger('pointerup', 1, 100, 100);
      finger('pointerdown', 1, 205, 100);
      finger('pointermove', 1, 300, 100);
      expect(range().value).toBe('75');
      expect(before().style.transform).toBe('translate(10%, 0%) scale(2)');
    });

    it('a trackpad pinch zooms a little with each small step, and a plain wheel does nothing', () => {
      const wheel = (deltaY: number, ctrlKey: boolean) =>
        act(() => {
          const e = new WheelEvent('wheel', {
            deltaY,
            cancelable: true,
            clientX: 200,
            clientY: 150,
          });
          Object.defineProperty(e, 'ctrlKey', { value: ctrlKey });
          frame().dispatchEvent(e);
        });
      const scale = () => Number(/scale\(([\d.]+)\)/.exec(before().style.transform)![1]);
      wheel(-2, false);
      expect(scale()).toBe(1);
      for (let i = 0; i < 6; i += 1) wheel(-2, true);
      expect(scale()).toBeCloseTo(1.13, 2);
      wheel(-120, true);
      expect(scale()).toBeCloseTo(1.86, 2);
      wheel(400, true);
      wheel(400, true);
      expect(scale()).toBe(1);
    });

    it('has buttons for the same, from fit to four times', () => {
      expect(zoomButton('out').disabled).toBe(true);
      for (let i = 0; i < 6; i += 1) click(zoomButton('in'));
      expect(zoomButton('in').disabled).toBe(true);
      expect(before().style.transform).toContain('scale(4)');
      click(zoomButton('fit'));
      expect(before().style.transform).toBe('translate(0%, 0%) scale(1)');
      expect(after().style.clipPath).toBe('inset(0 0 0 50%)');
    });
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
