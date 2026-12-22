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
});
