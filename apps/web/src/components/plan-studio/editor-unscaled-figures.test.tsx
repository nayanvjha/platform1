// @vitest-environment jsdom
import type { PlanScene } from '@tatva/contracts';
import { applyPlanCommand, createBlankPlan } from '@tatva/design';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { flushFrames, installDom } from './canvas/test-harness';
import { Editor } from './Editor';
import { ScaleGateFlag } from './furniture-flag';
import { openFreshStore } from './store-test-utils';

/**
 * PS-02 (AC-2), the component half of the check (`figure-surfaces.test.ts` is the grep half): the
 * whole editor on a plan traced over a never-scaled picture, with every panel tab opened and every
 * room, wall and opening of the list selected, shows no figure read from the picture, in its text
 * or in the names a screen reader reads. The same walk with the gate off finds them, so
 * the walk can fail. TEST FIXTURE.
 */
function traced(): PlanScene {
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
    { x: 4_130, y: 0 },
    { x: 4_130, y: 3_270 },
    { x: 0, y: 3_270 },
  ];
  at.forEach((a, i) => {
    p = applyPlanCommand(p, { type: 'add_wall', a, b: at[(i + 1) % 4]!, source: 'ai_estimate' });
  });
  return applyPlanCommand(p, {
    type: 'add_opening',
    opening: {
      wall_id: p.walls[0]!.id,
      kind: 'door',
      offset_mm: 2_000,
      width_mm: 900,
      height_mm: 2_100,
      sill_mm: 0,
      swing: 'left',
      side: 1,
    },
  });
}

/** A figure with a unit of the plan's own geometry. */
const SIZE = /\d[\d,.]*\s*(?:mm|m²|m2|sq ft|sq m|ft|metres?|millimetres?|m)(?![A-Za-z0-9²])/g;

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
});

/** Everything a person or a screen reader is told right now. Typed fields are their own words. */
function said(): string[] {
  const out: string[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n.textContent ?? '');
  for (const el of document.body.querySelectorAll('*'))
    for (const a of ['aria-label', 'title', 'aria-valuetext', 'aria-description'])
      if (el.hasAttribute(a)) out.push(el.getAttribute(a)!);
  return out;
}

async function walk(scaleGate: boolean): Promise<{ figures: Set<string>; clicked: number }> {
  installDom();
  window.localStorage.clear();
  await openFreshStore();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      // As the page mounts it: the lists and dialogs read the switch from context.
      <ScaleGateFlag.Provider value={scaleGate}>
        <Editor
          planId="6f1c2f9e-6c5b-4e8a-9a51-3a1d1b2c4d5f"
          initial={traced()}
          underlayUrl={null}
          onExit={() => undefined}
          spatial={{
            index: false,
            findings: false,
            recommendations: false,
            report: false,
            simulation: false,
            capture: false,
            scaleGate,
          }}
        />
      </ScaleGateFlag.Provider>,
    ),
  );
  flushFrames();
  const figures = new Set<string>();
  let clicked = 0;
  const read = () => {
    for (const text of said())
      for (const m of text.match(SIZE) ?? []) figures.add(`${m} | ${text}`);
  };
  const click = async (el: HTMLElement) => {
    await act(async () => {
      el.click();
      await Promise.resolve();
    });
    flushFrames();
    clicked += 1;
    read();
  };
  read();
  for (const tab of [...document.querySelectorAll<HTMLElement>('[role="tab"]')]) {
    await click(tab);
    const rows = () => [
      ...document.querySelectorAll<HTMLElement>('[data-testid="plan-outline"] button'),
    ];
    for (let i = 0; i < rows().length; i += 1) await click(rows()[i]!);
  }
  return { figures, clicked };
}

/**
 * What still shows a unit with the gate on. None is read from the picture: the floor's own level,
 * the grid steps of the drawing tool, and the assumed floor height inside three quantity formulas.
 * The list is exact, so any other figure fails.
 */
const NOT_FROM_THE_PICTURE = [
  '0 m | Ground floor, 0 m',
  '100 mm | 100 mm',
  '250 mm | 250 mm',
  '3000 mm | (external + internal length) × 3000 mm − openings',
  '3000 mm | Both face lengths of external and internal walls, as drawn with their corners, × 3000 mm − openings on each face',
  '3000 mm | Glass wall length × 3000 mm − openings',
  '50 mm | 50 mm',
  '500 mm | 500 mm',
];

describe('PS-02 AC-2: the editor on a plan never scaled', () => {
  it('gate off: the walk finds figures (so it can fail)', async () => {
    const off = await walk(false);
    expect(off.clicked).toBeGreaterThan(5);
    const picture = [...off.figures].filter((f) => !NOT_FROM_THE_PICTURE.includes(f));
    expect(picture.length).toBeGreaterThan(0);
  });

  it('gate on: no figure read from the picture, in the text or the accessible names', async () => {
    const on = await walk(true);
    expect(on.clicked).toBeGreaterThan(5);
    expect([...on.figures].sort()).toEqual([...NOT_FROM_THE_PICTURE].sort());
  });
});
