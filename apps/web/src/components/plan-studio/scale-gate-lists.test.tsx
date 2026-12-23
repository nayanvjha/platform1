// @vitest-environment jsdom
import type { PlanScene } from '@tatva/contracts';
import {
  applyPlanCommand,
  BOQ_NOT_SCALED_REASON,
  createBlankPlan,
  NOT_SCALED_WORDS,
} from '@tatva/design';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BoqView } from './BoqView';
import { previewSections } from './ChangePreview';
import { compareRows } from './editor3d/ComparePanel';
import { roomScheduleOf } from './editor3d/materials';
import { measureWords } from './editor3d/measure3d';
import { ElevationsPanel } from './ElevationsPanel';
import { calibReadout, shownUnits } from './format';
import { ScaleGateFlag } from './furniture-flag';
import { packSummary } from './pack/summary';
import { thingHeading } from './selected-actions';

/**
 * PS-02 (FR-5, AC-2): with the scale gate on, no list, preview, comparison or pack shows a size for
 * a plan traced over a picture that was never scaled. Off: as before. TEST FIXTURES.
 */
function traced(k = 1): PlanScene {
  let p = applyPlanCommand(createBlankPlan('Traced'), {
    type: 'set_underlay',
    underlay: {
      file_name: 'plan.png',
      width_px: 1_000,
      height_px: 800,
      mm_per_px: 10,
      calibrated: false,
      opacity: 0.5,
    },
  });
  const at = [
    { x: 0, y: 0 },
    { x: 4_000 * k, y: 0 },
    { x: 4_000 * k, y: 3_000 },
    { x: 0, y: 3_000 },
  ];
  at.forEach((a, i) => {
    p = applyPlanCommand(p, { type: 'add_wall', a, b: at[(i + 1) % 4]!, source: 'ai_estimate' });
  });
  return p;
}
const plan = traced();
const roomId = plan.rooms[0]!.id;
const SIZE = /\d[\d,.]*\s*(?:mm|m²|sq ft|sq m|ft)(?![A-Za-z])/;
const html = (el: ReactElement, on: boolean) =>
  renderToStaticMarkup(<ScaleGateFlag.Provider value={on}>{el}</ScaleGateFlag.Provider>).replace(
    /%20/g,
    ' ',
  );

describe('an unscaled plan in the web lists (PS-02)', () => {
  it('the bill of quantities gives the reason, not a figure', () => {
    const on = html(<BoqView doc={plan} units="metric" />, true);
    expect(on).toContain(BOQ_NOT_SCALED_REASON);
    expect(on).not.toMatch(/Floor finish area/);
    expect(html(<BoqView doc={plan} units="metric" />, false)).toMatch(/Floor finish area/);
    expect(roomScheduleOf(plan, roomId, 'metric', [], true).rooms[0]!.surfaces).toEqual([]);
  });

  it('elevations print "not scaled" for the width and keep the typed height', () => {
    const on = html(<ElevationsPanel plan={plan} />, true);
    expect(on).toContain(NOT_SCALED_WORDS);
    expect(html(<ElevationsPanel plan={plan} />, false)).not.toContain(NOT_SCALED_WORDS);
  });

  it('the selected room, a comparison and a preview show no size', () => {
    expect(thingHeading(plan, { kind: 'room', id: roomId }, 'metric', true)!.detail).toBe(
      'Not scaled yet',
    );
    expect(thingHeading(plan, { kind: 'room', id: roomId }, 'metric')!.detail).toMatch(/m x/);
    const rows = compareRows(createBlankPlan('Empty'), plan, true);
    expect(rows.map((r) => r.after)).toEqual([NOT_SCALED_WORDS]);
    expect(compareRows(createBlankPlan('Empty'), plan)[0]!.after).toMatch(SIZE);
    const proposal = {
      summary: 'Room 1 grows',
      area_changes: [{ name: 'Room 1', before_m2: 10, after_m2: 12 }],
      findings_added: [],
      findings_removed: [],
    } as unknown as Parameters<typeof previewSections>[0];
    expect(previewSections(proposal, 'metric').sizes).toHaveLength(1);
    expect(previewSections(proposal, 'metric', true).sizes).toEqual([]);
  });

  it('a length measured in 3D has no figure either', () => {
    expect(measureWords(1_200, shownUnits(plan, true, 'metric'))).toBe(
      'not scaled, measured in 3D',
    );
    expect(measureWords(1_200, shownUnits(plan, false, 'metric'))).toBe('1,200 mm, measured in 3D');
  });

  it('the architect pack summary names the rooms without a size', () => {
    const input = {
      plan,
      requirements: null,
      units: 'metric' as const,
      date: '23 December 2026',
      today: '2026-12-23',
    };
    const rooms = (s: ReturnType<typeof packSummary>) =>
      s.sections.flatMap((x) => x.lines).filter((l) => l.text.startsWith('Room 1, '));
    expect(rooms(packSummary({ ...input, scaleGate: true }))[0]!.text).toContain(
      NOT_SCALED_WORDS,
    );
    expect(rooms(packSummary(input as never))[0]!.text).toMatch(SIZE);
  });
});

describe('PS-02: the "Set the scale" read-out', () => {
  it('says the picked pixels and the typed millimetres, in any unit', () => {
    expect(calibReadout(412.3, '3000')).toBe('You picked 412 px, you typed 3,000 mm.');
    expect(calibReadout(412, '3.6 m')).toBe('You picked 412 px, you typed 3,600 mm.');
    expect(calibReadout(412, '10 ft')).toBe('You picked 412 px, you typed 3,048 mm.');
    expect(calibReadout(412, 'long')).toContain('Type the real length');
  });
});
