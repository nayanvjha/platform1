// @vitest-environment jsdom
import { OUTPUT_LEVEL_NOT_SCALED_LABEL } from '@tatva/contracts';
import { applyPlanCommand, createBlankPlan } from '@tatva/design';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { flushFrames, installDom } from './canvas/test-harness';
import { Editor } from './Editor';
import { openFreshStore } from './store-test-utils';

/** PS-05 (FR-7): the top bar label does not depend on the PS-02 scale gate switch. */

const uploaded = applyPlanCommand(createBlankPlan('Uploaded'), {
  type: 'set_underlay',
  underlay: {
    file_name: 'plan.png',
    width_px: 1_000,
    height_px: 800,
    mm_per_px: 10,
    calibrated: false,
    opacity: 0.6,
  },
});

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

describe('PS-05 Editor plan label', () => {
  it('says the sizes were not measured over an uncalibrated image, with no switch on', async () => {
    installDom();
    window.localStorage.clear();
    await openFreshStore();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() =>
      root!.render(
        <Editor
          planId="6f1c2f9e-6c5b-4e8a-9a51-3a1d1b2c4d5f"
          initial={uploaded}
          underlayUrl={null}
          onExit={() => undefined}
        />,
      ),
    );
    flushFrames();
    const badge = host.querySelector('[data-output-level="2"]');
    expect(badge?.textContent).toBe(OUTPUT_LEVEL_NOT_SCALED_LABEL);
  });

  it('section 6: opened from "Fix these first", it picks the elements and shows Checks', async () => {
    installDom();
    window.localStorage.clear();
    await openFreshStore();
    const drawn = {
      ...applyPlanCommand(createBlankPlan('Drawn'), {
        type: 'add_rect_room',
        x_mm: 0,
        y_mm: 0,
        w_mm: 3_000,
        h_mm: 3_000,
        name: 'Bedroom',
        room_type: 'bedroom',
      }),
      // A generated plan opens on the assistant, so only the link can show Checks.
      origin: { kind: 'generated' as const, variant: null, seed: null, edited: false },
    };
    const open = (initialLook: string[] | null) => {
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
      act(() =>
        root!.render(
          <Editor
            planId="6f1c2f9e-6c5b-4e8a-9a51-3a1d1b2c4d5e"
            initial={drawn}
            underlayUrl={null}
            onExit={() => undefined}
            initialLook={initialLook}
          />,
        ),
      );
      flushFrames();
      return {
        checks: host.querySelector('[role="tab"][aria-selected="true"]')?.textContent ?? '',
        name: [...host.querySelectorAll('input')].some((x) => x.value === 'Bedroom'),
      };
    };
    const plain = open(null);
    expect(plain.checks).not.toMatch(/Checks/);
    expect(plain.name).toBe(false);
    act(() => root!.unmount());
    host!.remove();
    const looked = open([drawn.rooms[0]!.id]);
    expect(looked.checks).toMatch(/Checks/);
    expect(looked.name).toBe(true);
  });
});
