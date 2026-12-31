// @vitest-environment jsdom
import type { PlanScene } from '@tatva/contracts';
import {
  applyPlanCommands,
  createBlankPlan,
  genericFurniture,
  genericPiece,
  planLevel,
} from '@tatva/design';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushFrames, installDom } from './canvas/test-harness';
import { FurnitureFlag } from './furniture-flag';
import { AWAKE_MS, EC013_COPY, STILL_DRAW_MS, View3D, type Mode3D } from './View3D';

/**
 * EC-013: the 3D view builds the real three.js scene (jsdom has no WebGL, so only the renderer is
 * a stand-in), measures every floor and piece it built and compares them with the 2D plan.
 */
vi.mock('three', async (orig) => {
  const real = await orig<typeof THREE>();
  class FakeRenderer {
    domElement = document.createElement('canvas');
    shadowMap = { enabled: false };
    setPixelRatio() {}
    getPixelRatio() {
      return 1;
    }
    setSize() {}
    render() {
      drawn.frames += 1;
    }
    dispose() {}
  }
  return { ...real, WebGLRenderer: FakeRenderer };
});

const drawn = vi.hoisted(() => ({ frames: 0 }));

let root: Root | null = null;
let host: HTMLElement;

function furnished(): PlanScene {
  const base = applyPlanCommands(createBlankPlan('Our home'), [
    {
      type: 'add_rect_room',
      x_mm: 0,
      y_mm: 0,
      w_mm: 4_000,
      h_mm: 3_500,
      name: 'Bedroom',
      room_type: 'bedroom',
    },
    {
      type: 'add_rect_room',
      x_mm: 4_000,
      y_mm: 0,
      w_mm: 3_000,
      h_mm: 3_500,
      name: 'Study',
      room_type: 'study',
    },
  ]);
  const lvl = planLevel(base).id;
  const bed = genericPiece(genericFurniture('bed_king')!, 'f1', lvl, {
    x_mm: 2_000,
    y_mm: 1_700,
    rotation_deg: 90,
  });
  return { ...base, furniture: [bed] };
}

function mount(plan: PlanScene, mode: Mode3D = 'orbit', extra: Record<string, unknown> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      createElement(
        FurnitureFlag.Provider,
        { value: true },
        createElement(View3D, { plan, mode, doc: plan, levelId: planLevel(plan).id, ...extra }),
      ),
    ),
  );
  act(() => flushFrames());
}

const buttonByText = (t: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === t) ?? null;

beforeEach(() => {
  installDom();
  HTMLCanvasElement.prototype.getContext = (() => ({})) as never;
  window.localStorage.clear();
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('EC-013 the 3D view agrees with the 2D plan', () => {
  it('builds every floor and piece where the plan puts them, so no warning shows', () => {
    mount(furnished());
    expect(host.querySelector('[data-testid="view3d-mismatch"]')).toBeNull();
    expect(host.textContent).toContain('King-size bed');
  });
});

describe('EC-013 light moods', () => {
  it('starts in daylight, switches to warm and remembers it in this browser', () => {
    mount(furnished());
    const warm = buttonByText('Warm')!;
    expect(buttonByText('Daylight')!.getAttribute('aria-pressed')).toBe('true');
    act(() => warm.click());
    expect(warm.getAttribute('aria-pressed')).toBe('true');
    expect(window.localStorage.getItem('tatva.view3d.lighting')).toBe('warm');
  });

  it('opens with the remembered mood', () => {
    window.localStorage.setItem('tatva.view3d.lighting', 'cool');
    mount(furnished());
    expect(buttonByText('Cool')!.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('EC-013 every floor of the home', () => {
  const twoFloors = () => {
    const p = furnished();
    return applyPlanCommands(p, [
      {
        type: 'add_level',
        name: 'First floor',
        height_mm: 3_000,
        copy_from: planLevel(p).id,
        copy: 'all',
      },
    ]);
  };

  it('offers all floors in orbit and says which floor the labels are on', () => {
    mount(twoFloors());
    const show = buttonByText(EC013_COPY.all_floors)!;
    expect(show).not.toBeNull();
    act(() => show.click());
    act(() => flushFrames());
    expect(host.textContent).toContain('Showing every floor.');
    expect(buttonByText(EC013_COPY.one_floor)).not.toBeNull();
    expect(host.querySelector('[data-testid="view3d-mismatch"]')).toBeNull();
  });

  it('does not offer all floors while walking', () => {
    mount(twoFloors(), 'walk');
    expect(buttonByText(EC013_COPY.all_floors)).toBeNull();
  });
});

describe('EC-013 a slow first frame', () => {
  it('offers the Isometric view when the first frame took too long', () => {
    let t = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (t += 1_000));
    const onUseIso = vi.fn();
    mount(furnished(), 'orbit', { onUseIso });
    expect(host.querySelector('[data-testid="view3d-slow"]')?.textContent).toContain(
      EC013_COPY.slow,
    );
    act(() => buttonByText(EC013_COPY.use_iso)!.click());
    expect(onUseIso).toHaveBeenCalledTimes(1);
  });

  it('says nothing when the first frame was quick', () => {
    vi.spyOn(performance, 'now').mockReturnValue(5);
    mount(furnished());
    expect(host.querySelector('[data-testid="view3d-slow"]')).toBeNull();
  });
});

describe('AHS-P08.2 the first frame time is never negative', () => {
  it('reports ms >= 0 when the frame timestamp is earlier than the effect start', () => {
    // A rAF timestamp is the frame's start time, so it can be earlier than the moment the
    // effect ran. The phone page posts this as bridge `drawn {ms}`, which rejects negatives.
    const queued: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (cb) => {
      queued.push(cb);
      return queued.length;
    };
    vi.spyOn(performance, 'now').mockReturnValue(5_000);
    const onFirstFrame = vi.fn();
    const onUseIso = vi.fn();
    mount(furnished(), 'orbit', { onFirstFrame, onUseIso });
    act(() => {
      for (const cb of queued.splice(0)) cb(1_000);
    });
    expect(onFirstFrame).toHaveBeenCalledTimes(1);
    const ms = onFirstFrame.mock.calls[0]![0] as number;
    expect(ms).toBeGreaterThanOrEqual(0);
    expect(host.querySelector('[data-testid="view3d-slow"]')).toBeNull();
  });
});

describe('a still view is not drawn on every frame', () => {
  it('draws while something moves, rests after, and wakes for a touch and for a command', () => {
    let clock = 1_000;
    let queued: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (cb) => {
      queued.push(cb);
      return queued.length;
    };
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    /** Runs `ms` of frames, 16 ms apart, and says how many of them were drawn. */
    const run = (ms: number) => {
      drawn.frames = 0;
      for (let t = 0; t < ms; t += 16) {
        clock += 16;
        const now = queued;
        queued = [];
        act(() => now.forEach((cb) => cb(clock)));
      }
      return drawn.frames;
    };
    mount(furnished());
    expect(run(AWAKE_MS)).toBeGreaterThan(30);
    run(200);
    // Five still seconds: about one drawing each STILL_DRAW_MS, not 300.
    const still = run(5_000);
    expect(still).toBeGreaterThan(0);
    expect(still).toBeLessThanOrEqual(5_000 / STILL_DRAW_MS + 1);

    act(() => {
      host.querySelector('canvas')!.dispatchEvent(new Event('pointermove', { bubbles: true }));
    });
    expect(run(320)).toBe(20);
    run(1_000);

    // A light mood changes the picture without a touch on it: the next frame shows it.
    act(() => buttonByText('Warm')!.click());
    expect(run(16)).toBe(1);
  });
});
