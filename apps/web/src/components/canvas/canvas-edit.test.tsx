// @vitest-environment jsdom
import { pasteRefusedLine } from '@tatva/contracts';
import { scene } from '@tatva/core';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fadeProps,
  flipProps,
  pasteName,
  shapeWindow,
  startCrop,
  suggestedWindow,
} from './canvas-edit';
import { menuItems } from './CanvasEditor';
import { CropOverlay } from './CropOverlay';
import { SelectionBar } from './SelectionBar';

/** SMC-04: the crop overlay, the selection bar and the words after a paste. */
const el = (o: Partial<scene.SceneElement> = {}): scene.SceneElement => ({
  id: 'a',
  type: 'image',
  parent_id: null,
  z: 1,
  x: 0,
  y: 0,
  w: 400,
  h: 200,
  rotation: 0,
  props: { file_id: 'f' },
  locked: false,
  version: 1,
  ...o,
});
const focus = { x: 0.7, y: 0.2, w: 0.2, h: 0.4 };

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const render = (ui: ReactElement) => act(() => root.render(ui));
/** One control by what a person hears: its label, or its words. */
const named = (selector: string, name: string | RegExp) =>
  [...host.querySelectorAll<HTMLElement>(selector)].find((e) => {
    const words =
      e.getAttribute('aria-label') ?? (e.textContent || e.closest('label')?.textContent) ?? '';
    return typeof name === 'string' ? words.trim() === name : name.test(words);
  });
const button = (name: string | RegExp) => named('button', name);
const byTest = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (e?: HTMLElement | null) => act(() => e!.click());
const key = (e: HTMLElement | undefined | null, k: string, shiftKey = false) =>
  act(() => {
    e!.dispatchEvent(
      new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true }),
    );
  });
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function overlay(e = el(), box: scene.FocusBox | null = focus) {
  const onApply = vi.fn();
  const onCancel = vi.fn();
  render(
    <CropOverlay
      src="x.jpg"
      start={startCrop(e, { w: 800, h: 400 })}
      place={{ x: 0, y: 0, rotation: 0, scale: 1 }}
      flip={scene.flipOf(e.props)}
      focus={box}
      onApply={onApply}
      onCancel={onCancel}
    />,
  );
  return { onApply, onCancel, window: byTest('canvas-crop-window')! };
}

describe('crop overlay', () => {
  it('takes focus, moves and resizes from the keyboard, and Enter applies', () => {
    const { onApply, window } = overlay();
    expect(document.activeElement).toBe(window);
    const left = button(/^Left edge/);
    key(left, 'ArrowRight', true);
    key(left, 'ArrowRight');
    key(window, 'ArrowLeft');
    key(window, 'ArrowUp', true);
    key(window, 'Enter');
    expect(onApply).toHaveBeenCalledWith({ t: 0, r: 0.01, b: 0.01, l: 0.05 });
  });

  it('Escape and Cancel leave the picture alone', () => {
    const { onApply, onCancel, window } = overlay();
    key(window, 'ArrowDown', true);
    key(window, 'Escape');
    click(button('Cancel'));
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onApply).not.toHaveBeenCalled();
  });

  it('a suggestion is only drawn until it is tapped', () => {
    const { onApply } = overlay();
    click(named('input[type=radio]', '1:1'));
    expect(byTest('canvas-crop-suggested')?.textContent).toBe('Suggested crop');
    click(button('Apply'));
    expect(onApply).toHaveBeenLastCalledWith({ t: 0, r: 0.25, b: 0, l: 0.25 });
    click(button('Use suggested crop'));
    expect(byTest('canvas-crop-suggested')).toBeNull();
    click(button('Apply'));
    expect(onApply).toHaveBeenLastCalledWith({ t: 0, r: 0, b: 0, l: 0.5 });
  });

  it('without a suggestion there is nothing to tap; a product keeps its card shape', () => {
    overlay(el(), null);
    expect(button('Use suggested crop')).toBeUndefined();
    act(() => root.unmount());
    root = createRoot(host);
    overlay(el({ type: 'product', w: 240, h: 320 }), null);
    expect(host.querySelector('input[type=radio]')).toBeNull();
    expect(button('Whole picture')).toBeUndefined();
  });
});

describe('what the window starts from', () => {
  it('a stored crop opens where it was, as a flipped picture is seen', () => {
    const crop = { t: 0, r: 0, b: 0, l: 0.5 };
    const s = startCrop(el({ w: 200, props: { file_id: 'f', crop, flip_x: true } }), {
      w: 800,
      h: 400,
    });
    expect(s.shown).toEqual({ t: 0, r: 0.5, b: 0, l: 0 });
    expect(s.full).toEqual({ x: 0, y: 0, w: 400, h: 200 });
  });
  it('a product starts from what its card can show, in the picture’s own proportions', () => {
    const s = startCrop(el({ type: 'product', w: 240, h: 320 }), { w: 800, h: 400 });
    expect(s.full.w / s.full.h).toBeCloseTo(2);
    const seen =
      (s.full.w * (1 - s.shown.l - s.shown.r)) / (s.full.h * (1 - s.shown.t - s.shown.b));
    expect(seen).toBeCloseTo(240 / (320 * 0.66), 2);
  });
  it('the same picture gives the same suggestion, mirrored when it is flipped', () => {
    const s = startCrop(el(), { w: 800, h: 400 });
    const at = (x: boolean) => suggestedWindow(s, '1:1', focus, { x, y: false });
    expect(at(false)).toEqual(at(false));
    expect(at(false)).toEqual({ t: 0, r: 0, b: 0, l: 0.5 });
    expect(at(true)).toEqual({ t: 0, r: 0.5, b: 0, l: 0 });
    expect(shapeWindow(s, s.shown, 'free')).toEqual(s.shown);
  });
});

describe('selection bar', () => {
  const bar = (e: scene.SceneElement) => {
    const on = { onCrop: vi.fn(), onProps: vi.fn(), onFade: vi.fn() };
    render(<SelectionBar el={e} {...on} />);
    return on;
  };
  it('flips, and flipping again leaves no trace; other props stay', () => {
    const on = bar(el({ props: { file_id: 'f', decor: true } }));
    click(button('Flip horizontally'));
    expect(on.onProps).toHaveBeenCalledWith({ file_id: 'f', decor: true, flip_x: true });
    expect(flipProps(el({ props: { file_id: 'f', flip_x: true } }), 'x')).toEqual({ file_id: 'f' });
  });
  it('opacity shows while it moves and is kept once, when let go', () => {
    const on = bar(el({ type: 'shape', props: { shape: 'rectangle' } }));
    expect(button('Crop')).toBeUndefined();
    const slider = host.querySelector<HTMLInputElement>('input[type=range]')!;
    expect(slider.closest('label')?.textContent).toMatch(/^Opacity/);
    const slide = (v: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, v);
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      });
    slide('60');
    slide('40');
    expect(on.onFade).toHaveBeenLastCalledWith(0.4);
    expect(on.onProps).not.toHaveBeenCalled();
    act(() => void slider.dispatchEvent(new Event('pointerup', { bubbles: true })));
    act(() => void slider.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    expect(on.onProps).toHaveBeenCalledTimes(1);
    expect(on.onProps).toHaveBeenCalledWith({ shape: 'rectangle', opacity: 0.4 });
    expect(fadeProps(el({ props: { opacity: 0.4 } }), 1)).toEqual({});
  });
});

describe('menu and words', () => {
  it('crop and flip are in the menu only while the switch is on, for a picture that is not locked', () => {
    const labels = (edit: boolean, target = el()) =>
      menuItems(['a'], true, { interior: true, edit, target }).map((m) => m.label);
    expect(labels(true)).toEqual(
      expect.arrayContaining(['Crop', 'Flip horizontally', 'Flip vertically']),
    );
    expect(labels(false)).not.toContain('Crop');
    expect(labels(true, el({ locked: true }))).not.toContain('Crop');
    expect(labels(true, el({ type: 'shape', props: {} }))).not.toContain('Crop');
  });
  it('a refused paste names the item and says why', () => {
    const items = new Map([
      ['1', { type: 'product' as const, props: { name: 'Cane chair' } }],
      ['2', { type: 'image' as const, props: {} }],
    ]);
    const line = (r: Parameters<typeof pasteRefusedLine>[0]) =>
      pasteRefusedLine(r, (x) => pasteName(items.get(x)));
    expect(line([])).toBeNull();
    expect(line([{ element_id: '1', reason: 'licence_withdrawn' }])).toBe(
      'Cane chair was not pasted: it is no longer offered.',
    );
    expect(line([{ element_id: '2', reason: 'file_not_available' }])).toBe(
      'A picture was not pasted: you can only use it on the canvas it came from.',
    );
    expect(
      line([
        { element_id: '1', reason: 'file_not_available' },
        { element_id: '2', reason: 'file_not_available' },
      ]),
    ).toBe('2 items were not pasted: you can only use them on the canvas they came from.');
  });
});
