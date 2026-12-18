// @vitest-environment jsdom
import { applyPlanCommand, type CaptureState, createBlankPlan } from '@tatva/design';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpatialCaptureConfirm } from './SpatialCaptureConfirm';
import { initialCaptureState, planNeedsCapture } from './spatial-capture';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** SI-003: an uploaded plan (extracted walls) needs the confirm-geometry gate; a Studio plan does
 * not. The checklist lets the user confirm the four manual steps and never scores before then. */

const studioPlan = applyPlanCommand(createBlankPlan('Studio'), {
  type: 'add_rect_room',
  x_mm: 0,
  y_mm: 0,
  w_mm: 4000,
  h_mm: 4000,
  name: 'Room',
  room_type: 'bedroom',
});

const uploadedPlan = applyPlanCommand(createBlankPlan('Upload'), {
  type: 'add_rect_room',
  x_mm: 0,
  y_mm: 0,
  w_mm: 4000,
  h_mm: 4000,
  name: 'Room',
  room_type: 'bedroom',
  source: 'extracted',
});

describe('planNeedsCapture / initialCaptureState (SI-003)', () => {
  it('flags an uploaded (extracted) plan and not a Studio plan', () => {
    expect(planNeedsCapture(uploadedPlan)).toBe(true);
    expect(planNeedsCapture(studioPlan)).toBe(false);
  });

  it('starts a Studio plan confirmed and an uploaded plan unconfirmed', () => {
    expect(initialCaptureState(studioPlan).scaleSet).toBe(true);
    const up = initialCaptureState(uploadedPlan);
    expect(up.scaleSet).toBe(false);
    expect(up.boundariesConfirmed).toBe(false);
  });
});

let host: HTMLElement | null = null;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});
function render(node: React.ReactElement) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

describe('SpatialCaptureConfirm (SI-003)', () => {
  const unconfirmed: CaptureState = {
    scaleSet: false,
    boundariesConfirmed: false,
    roomTypesConfirmed: false,
    entranceConfirmed: false,
  };

  it('lists the requirements and toggles a manual confirmation', () => {
    const onChange = vi.fn();
    const el = render(
      <SpatialCaptureConfirm scene={uploadedPlan} state={unconfirmed} onChange={onChange} />,
    );
    expect(el.querySelectorAll('[data-testid="si-capture-req"]').length).toBeGreaterThanOrEqual(5);
    const box = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    act(() => {
      box.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalled();
  });

  // PS-02: with the scale gate on, the scale row is words and a button; never a checkbox.
  const withImage = (calibrated: boolean) => {
    let plan = applyPlanCommand(uploadedPlan, {
      type: 'set_underlay',
      underlay: {
        file_name: 'TEST-plan.png',
        width_px: 1000,
        height_px: 800,
        mm_per_px: 10,
        calibrated: false,
        opacity: 0.5,
      },
    });
    if (calibrated) plan = applyPlanCommand(plan, { type: 'calibrate_underlay', factor: 0.75 });
    return plan;
  };
  const ticked = { ...unconfirmed, scaleSet: true };
  const scaleRowBoxes = (el: HTMLElement) =>
    [...el.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].filter((b) =>
      (b.parentElement?.textContent ?? '').includes('reference dimension'),
    );

  it('scale gate on: an uncalibrated image says Not scaled yet, whatever the box said, and offers Set the scale', () => {
    const onSetScale = vi.fn();
    const el = render(
      <SpatialCaptureConfirm
        scene={withImage(false)}
        state={ticked}
        onChange={vi.fn()}
        scaleGate
        onSetScale={onSetScale}
      />,
    );
    expect(el.querySelector('[data-testid="si-scale-row"]')?.textContent).toBe('Not scaled yet');
    expect(scaleRowBoxes(el)).toHaveLength(0);
    const button = [...el.querySelectorAll('button')].find(
      (b) => b.textContent === 'Set the scale',
    )!;
    act(() => button.click());
    expect(onSetScale).toHaveBeenCalledTimes(1);
  });

  it('scale gate on: a calibrated image says the scale came from a typed length', () => {
    const el = render(
      <SpatialCaptureConfirm
        scene={withImage(true)}
        state={unconfirmed}
        onChange={vi.fn()}
        scaleGate
      />,
    );
    expect(el.querySelector('[data-testid="si-scale-row"]')?.textContent).toBe(
      'Scale set from a length you typed',
    );
    expect([...el.querySelectorAll('button')].some((b) => b.textContent === 'Set the scale')).toBe(
      false,
    );
  });

  it('scale gate off: the old checkbox is unchanged', () => {
    const el = render(
      <SpatialCaptureConfirm scene={withImage(false)} state={ticked} onChange={vi.fn()} />,
    );
    expect(el.querySelector('[data-testid="si-scale-row"]')).toBeNull();
    expect(scaleRowBoxes(el)).toHaveLength(1);
  });
});
