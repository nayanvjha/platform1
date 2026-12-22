// @vitest-environment jsdom
import type { PlanScene } from '@tatva/contracts';
import { analysePlan, applyPlanCommand, createBlankPlan } from '@tatva/design';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { AnnotationLayer } from './canvas/AnnotationLayer';
import { StaticLayer } from './canvas/StaticLayer';

/** PS-02 (FR-5, FR-7): canvas lengths name their basis; an unscaled plan shows no figure. */

const room = (p: PlanScene) =>
  applyPlanCommand(p, {
    type: 'add_rect_room',
    x_mm: 0,
    y_mm: 0,
    w_mm: 4_000,
    h_mm: 3_000,
    name: 'Living',
    room_type: 'living',
  });
const drawn = room(createBlankPlan('Drawn'));
const uploaded = room(
  applyPlanCommand(createBlankPlan('Uploaded'), {
    type: 'set_underlay',
    underlay: {
      file_name: 'plan.png',
      width_px: 1_000,
      height_px: 800,
      mm_per_px: 10,
      calibrated: false,
      opacity: 0.6,
    },
  }),
);

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

function canvas(plan: PlanScene, scaleGate: boolean): string {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const analysis = analysePlan(plan);
  act(() =>
    root!.render(
      <svg>
        <AnnotationLayer
          plan={plan}
          analysis={analysis}
          units="metric"
          fontMm={200}
          selectedDims={new Set()}
          selectedNotes={new Set()}
          roomSizes={{ all: true, rooms: {} }}
          runningDims
          scaleGate={scaleGate}
          roomLabels
        />
        <StaticLayer
          plan={plan}
          analysis={analysis}
          units="metric"
          fontMm={200}
          warnRooms={new Set()}
          underlayUrl={null}
          selectedRooms={new Set()}
          selectedWalls={new Set()}
          selectedOpenings={new Set()}
          roomLabelSizes="metric"
          scaleGate={scaleGate}
        />
      </svg>,
    ),
  );
  return host.textContent ?? '';
}

describe('PS-02 canvas dimension basis', () => {
  it('names inside, outside and centre to centre on a scaled plan', () => {
    const text = canvas(drawn, true);
    expect(text).toContain('mm inside');
    expect(text).toContain('mm outside');
    expect(text).toContain('mm centre to centre');
    expect(text).toContain('wall 4,000 mm centre to centre');
    expect(text).toContain('Sizes in room names are wall centre to wall centre.');
  });

  it('shows "not scaled" and no figure over an image never calibrated', () => {
    const text = canvas(uploaded, true);
    expect(text).toContain('not scaled');
    expect(text).not.toMatch(/\d ?(mm|m²|m\b)/);
  });

  it('is unchanged with the switch off', () => {
    const text = canvas(drawn, false);
    expect(text).not.toContain('inside');
    expect(text).not.toContain('not scaled');
  });
});

describe('PS-02 an unscaled plan is not read out as a size either', () => {
  const said = () =>
    [...host!.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')).join(' ');
  /** The picture deleted after tracing: nothing was measured, so nothing may be shown. */
  const orphaned = applyPlanCommand(
    applyPlanCommand(uploaded, {
      type: 'add_wall',
      a: { x: 0, y: 5_000 },
      b: { x: 3_000, y: 5_000 },
      source: 'ai_estimate',
    }),
    { type: 'set_underlay', underlay: null },
  );

  it.each([
    ['over the picture', uploaded],
    ['after the picture is deleted', orphaned],
  ])('%s', (_, plan) => {
    const text = canvas(plan, true);
    expect(`${text} ${said()}`).not.toMatch(/\d ?(mm|m²|m\b|metres|square)/);
  });
});
