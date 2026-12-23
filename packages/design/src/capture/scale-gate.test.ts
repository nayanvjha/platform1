import { describe, expect, it } from 'vitest';
import { applyPlanCommand } from '../plan/commands';
import { createBlankPlan } from '../plan/model';
import { captureRequirements, scaleKnown, type CaptureState } from './confirm';
import { calibrationFromReference } from './scale';

/** PS-02: a plan is "scale set" only from a typed length, never from a ticked box. TEST FIXTURES. */

const underlay = {
  file_name: 'plan.png',
  width_px: 1_000,
  height_px: 800,
  mm_per_px: 10,
  calibrated: false,
  opacity: 0.5,
};
const ticked: CaptureState = {
  scaleSet: true,
  boundariesConfirmed: true,
  roomTypesConfirmed: true,
  entranceConfirmed: true,
};
const scaleRow = (plan: ReturnType<typeof createBlankPlan>, scaleGate: boolean) =>
  captureRequirements(plan, ticked, { scaleGate }).find((r) => r.key === 'scale_set')!.met;

describe('calibrationFromReference (FR-1)', () => {
  it('turns two picked points and a typed length into the calibrate factor', () => {
    // 400 px apart at 10 mm per px is 4,000 scene mm; typed 3,000 mm, so the factor is 0.75.
    const r = calibrationFromReference({
      mmPerPx: 10,
      a: { x: 0, y: 0 },
      b: { x: 4_000, y: 0 },
      realLengthMm: 3_000,
    });
    expect(r).toEqual({ ok: true, factor: 0.75, mmPerPx: 7.5 });
  });

  it('names both errors and never throws', () => {
    const tooShort = calibrationFromReference({
      mmPerPx: 10,
      a: { x: 0, y: 0 },
      b: { x: 50, y: 0 },
      realLengthMm: 3_000,
    });
    expect(tooShort).toEqual({ ok: false, error: 'reference_too_short_pixels' });
    for (const realLengthMm of [50, 250_000, Number.NaN])
      expect(
        calibrationFromReference({
          mmPerPx: 10,
          a: { x: 0, y: 0 },
          b: { x: 4_000, y: 0 },
          realLengthMm,
        }),
      ).toEqual({ ok: false, error: 'reference_length_out_of_range' });
    expect(
      calibrationFromReference({
        mmPerPx: 0,
        a: { x: 0, y: 0 },
        b: { x: 4_000, y: 0 },
        realLengthMm: 3_000,
      }),
    ).toEqual({ ok: false, error: 'reference_too_short_pixels' });
  });
});

describe('scaleKnown and the scale_set requirement (FR-2, FR-9)', () => {
  it('a drawn plan with no image is in real units', () => {
    const plan = createBlankPlan('Drawn');
    expect(scaleKnown(plan)).toBe(true);
  });

  it('an uploaded image never calibrated is not scaled, whatever the box says', () => {
    const plan = applyPlanCommand(createBlankPlan('Uploaded'), { type: 'set_underlay', underlay });
    expect(scaleKnown(plan)).toBe(false);
    expect(scaleRow(plan, true)).toBe(false);
    // The switch off keeps the old behaviour: the stored answer decides.
    expect(scaleRow(plan, false)).toBe(true);
  });

  it('calibrating from a typed length makes it scaled', () => {
    let plan = applyPlanCommand(createBlankPlan('Calibrated'), { type: 'set_underlay', underlay });
    const r = calibrationFromReference({
      mmPerPx: 10,
      a: { x: 0, y: 0 },
      b: { x: 4_000, y: 0 },
      realLengthMm: 3_000,
    });
    if (!r.ok) throw new Error('calibration');
    plan = applyPlanCommand(plan, { type: 'calibrate_underlay', factor: r.factor });
    expect(scaleKnown(plan)).toBe(true);
    expect(scaleRow(plan, true)).toBe(true);
  });
});

describe('deleting the picture measures nothing', () => {
  const traced = applyPlanCommand(
    applyPlanCommand(createBlankPlan('Traced'), { type: 'set_underlay', underlay }),
    {
      type: 'add_wall',
      a: { x: 0, y: 0 },
      b: { x: 3_000, y: 0 },
      source: 'ai_estimate',
    },
  );

  it('stays unscaled when the picture is removed before a scale was set', () => {
    expect(scaleKnown(applyPlanCommand(traced, { type: 'set_underlay', underlay: null }))).toBe(
      false,
    );
  });

  it('stays scaled when the picture is removed after the scale was set', () => {
    const set = applyPlanCommand(traced, { type: 'calibrate_underlay', factor: 0.75 });
    expect(scaleKnown(applyPlanCommand(set, { type: 'set_underlay', underlay: null }))).toBe(true);
  });
});
