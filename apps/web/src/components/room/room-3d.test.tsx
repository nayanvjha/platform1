// @vitest-environment jsdom
import type { PlanScene } from '@tatva/contracts';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Room3D from './Room3D';
import { recordedDrawing } from './testing/recorded-room';
import { WalkSwitch } from './walk-switch';

const seen = vi.hoisted(() => ({ look: vi.fn(), walks: 0 }));
vi.mock('../room-view/scene3d', () => ({
  SceneView: class {
    look = seen.look;
    put = () => true;
    missing = () => [];
    close = () => undefined;
  },
}));
vi.mock('../room-view/walk/Walk', () => {
  seen.walks++;
  return {
    default: ({ onClose, onFail }: { onClose: () => void; onFail: () => void }) => (
      <div role="dialog">
        <button onClick={onClose}>Back to your plan</button>
        <button onClick={onFail}>Break</button>
      </div>
    ),
  };
});
const plan = {} as PlanScene;
const draw = () => Promise.resolve(recordedDrawing);
const room = <Room3D plan={plan} finish="oak-natural" label="Your room" draw={draw} />;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const show = (node: ReactNode) => act(() => Promise.resolve(root.render(node)));
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);
const press = async (name: string) => {
  await vi.waitFor(async () => {
    await act(() => new Promise((r) => setTimeout(r, 10)));
    if (!button(name)) throw new Error(`no button "${name}"`);
  });
  await act(() => Promise.resolve(button(name)!.click()));
};
const walking = () => host.querySelector('[role="dialog"]') !== null;

beforeEach(() => {
  seen.look.mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(() => Promise.resolve(root.unmount()));
  host.remove();
});

describe('standing inside the planned room', () => {
  it('is today’s view while the switch is off, and nothing of the walk is fetched', async () => {
    await show(<WalkSwitch on={false}>{room}</WalkSwitch>);
    await press('Stand inside');
    expect(seen.look).toHaveBeenLastCalledWith(true);
    await press('See it from above');
    expect(seen.look).toHaveBeenLastCalledWith(false);
    expect([seen.walks, walking()]).toEqual([0, false]);
  });

  it('opens the walk while it is on, and falls back to today’s view when that fails', async () => {
    await show(<WalkSwitch on>{room}</WalkSwitch>);
    await press('Stand inside');
    await press('Back to your plan');
    expect(walking()).toBe(false);
    expect(seen.look).not.toHaveBeenCalled();
    await press('Stand inside');
    await press('Break');
    expect(walking()).toBe(false);
    expect(seen.look).toHaveBeenLastCalledWith(true);
    // From then on the button is the plain view on this device.
    await press('See it from above');
    await press('Stand inside');
    expect(walking()).toBe(false);
  });
});
