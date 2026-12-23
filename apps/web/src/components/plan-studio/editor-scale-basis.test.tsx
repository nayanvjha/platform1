// @vitest-environment jsdom
import { applyPlanCommand, createBlankPlan } from '@tatva/design';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { flushFrames, installDom } from './canvas/test-harness';
import { Editor } from './Editor';
import { openFreshStore } from './store-test-utils';

/** PS-02: the Editor hands the scale gate switch to the canvas. */

const drawn = applyPlanCommand(createBlankPlan('Drawn'), {
  type: 'add_rect_room',
  x_mm: 0,
  y_mm: 0,
  w_mm: 4_000,
  h_mm: 3_000,
  name: 'Living',
  room_type: 'living',
});

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

describe('PS-02 Editor wiring', () => {
  it('names the wall basis on the canvas with the switch on', async () => {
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
          initial={drawn}
          underlayUrl={null}
          onExit={() => undefined}
          spatial={{
            index: false,
            findings: false,
            recommendations: false,
            report: false,
            simulation: false,
            capture: false,
            scaleGate: true,
          }}
        />,
      ),
    );
    flushFrames();
    expect(host.textContent).toContain('mm centre to centre');
  });
});
