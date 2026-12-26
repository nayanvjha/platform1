// @vitest-environment jsdom
import { applyPlanCommand, createBlankPlan } from '@tatva/design';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { webFlagOn, WEB_FLAG_VARS, type WebFlag } from '../../lib/web-features';
import { View3DTools } from './3d/View3DTools';
import { flushFrames, installDom } from './canvas/test-harness';
import { Editor } from './Editor';
import { SpatialSection, type SpatialFlags } from './SpatialSection';
import { openFreshStore } from './store-test-utils';

/**
 * QA-09 AC-3 for the Plan Studio switches the website reads: each one off takes its own part away
 * and leaves the rest, and on again shows the same thing from the same plan. The website reads
 * these from its own server variables (`WEB_FLAG_VARS`), so the props here are what the page
 * passes after reading them; a `features.*` settings row alone does not reach them.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** One kitchen with a facing, in a named city: enough to score. */
const plan = {
  ...applyPlanCommand(createBlankPlan('TEST switch kitchen'), {
    type: 'add_rect_room',
    x_mm: 0,
    y_mm: 0,
    w_mm: 4_000,
    h_mm: 3_000,
    name: 'Kitchen',
    room_type: 'kitchen',
    source: 'user',
  }),
  facing: 'east' as const,
};
const ON: SpatialFlags = {
  index: true,
  findings: true,
  recommendations: true,
  report: true,
  simulation: true,
  capture: false,
};

let root: Root | null = null;
let host: HTMLElement | null = null;
function show(node: ReactNode) {
  if (!host) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => root!.render(node));
  return host;
}
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host = null;
  document.body.innerHTML = '';
});

const section = (flags: SpatialFlags, needsCapture = false) =>
  show(
    <SpatialSection
      scene={plan}
      city="Pune"
      flags={flags}
      planTitle="TEST switch kitchen"
      sim={{
        layer: 'off',
        onLayer: () => undefined,
        hour: 0,
        onHour: () => undefined,
        hourLabels: [],
        sunAvailable: false,
      }}
      capture={
        needsCapture
          ? {
              needs: true,
              state: {
                scaleSet: false,
                boundariesConfirmed: false,
                roomTypesConfirmed: false,
                entranceConfirmed: false,
              },
              onChange: () => undefined,
            }
          : undefined
      }
    />,
  ).textContent ?? '';

describe('Spatial switches on the website', () => {
  it.each([
    ['index', /Not a professional assessment/i],
    ['findings', /What stands out/],
    ['recommendations', /What you could change/],
    ['report', /Spatial Snapshot/],
    ['simulation', /See it on the plan/],
  ] as const)('spatial %s: its panel goes and comes back', (flag, words) => {
    const only: SpatialFlags = {
      index: false,
      findings: false,
      recommendations: false,
      report: false,
      simulation: false,
      capture: false,
      [flag]: true,
    };
    const before = section(only);
    expect(before).toMatch(words);
    expect(section({ ...only, [flag]: false })).toBe('');
    expect(section(only)).toMatch(words);
    // Off with every other panel on: the others stay.
    expect(section(ON)).toMatch(words);
    expect(section({ ...ON, [flag]: false }).length).toBeGreaterThan(0);
  });

  it('spatial capture: the confirm step shows only while on', () => {
    const words = /Confirm the plan before scoring/;
    expect(section({ ...ON, capture: true }, true)).toMatch(words);
    expect(section({ ...ON, capture: false }, true)).not.toMatch(words);
    expect(section({ ...ON, capture: true }, true)).toMatch(words);
  });
});

describe('plan_saved_cameras', () => {
  it('off hides the saved views; on again lists the same view from the plan', () => {
    const saved = [
      {
        name: 'From the door',
        kind: 'orbit' as const,
        target: { x_mm: 0, y_mm: 0, z_mm: 0 },
        yaw_deg: 0,
        pitch_deg: 30,
        distance_mm: 5_000,
        eye: null,
      },
    ];
    const tools = (cameras: boolean) =>
      show(
        <View3DTools
          ceilings={false}
          cameras={cameras}
          walk={false}
          saved={saved}
          onCeilings={() => undefined}
          onSun={() => null}
          onSave={() => undefined}
          onGo={() => undefined}
          onDelete={() => undefined}
        />,
      ).textContent ?? '';
    expect(tools(true)).toContain('From the door');
    expect(tools(false)).toBe('');
    expect(tools(true)).toContain('From the door');
  });
});

describe('plan_tape_measure', () => {
  beforeEach(async () => {
    installDom();
    window.localStorage.clear();
    await openFreshStore();
  });
  afterEach(() => Reflect.deleteProperty(window, 'matchMedia'));

  it('off takes the "Wall lengths" switch out of the editor', async () => {
    window.matchMedia = (q: string) => ({
      matches: q.includes('min-width'),
      media: q,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    });
    const editor = async (runningDims: boolean) => {
      act(() => root?.unmount());
      host?.remove();
      host = null;
      const el = show(
        <Editor
          planId="switch1"
          initial={plan}
          underlayUrl={null}
          onExit={() => undefined}
          mode="advanced"
          spatial={{ ...ON, runningDims }}
        />,
      );
      flushFrames();
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
      return el.textContent ?? '';
    };
    expect(await editor(true)).toContain('Wall lengths');
    expect(await editor(false)).not.toContain('Wall lengths');
    expect(await editor(true)).toContain('Wall lengths');
  });
});

describe('the server variables', () => {
  it.each([
    'spatial_index',
    'spatial_findings',
    'spatial_recommendations',
    'spatial_report',
    'spatial_simulation',
    'spatial_capture',
    'plan_tape_measure',
    'plan_saved_cameras',
    'plan_export_ifc',
    'plan_export_boq_xlsx',
  ] satisfies WebFlag[])('%s: "off" wins even where the default is on', (id) => {
    const read = (value?: string) =>
      webFlagOn(id, { APP_ENV: 'staging', [WEB_FLAG_VARS[id]]: value });
    expect([read('on'), read('off'), read(undefined)]).toEqual([true, false, true]);
  });
});
