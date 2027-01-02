// @vitest-environment jsdom
import type { room } from '@tatva/contracts';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  centredAt,
  clash,
  distance,
  feet,
  kept,
  nearestWall,
  openingWords,
  roomsIn,
  USUAL,
  usually,
  type Placed,
} from './openings';
import { startWords } from './room-model';
import { StartRoom } from './StartRoom';
import { recordedRoom } from './testing/recorded-room';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ROOM = { width_mm: 3_658, length_mm: 4_267 };
type Side = room.Side;
const door = (side: Side, at_mm: number): Placed => ({
  kind: 'door',
  side,
  at_mm,
  ...USUAL.door,
});
const win = (side: Side, at_mm: number): Placed => ({
  kind: 'window',
  side,
  at_mm,
  ...USUAL.window,
});

describe('where an opening is', () => {
  it('goes to the nearest wall and never past its end', () => {
    expect(nearestWall(ROOM, { x: 2_000, y: 100 })).toEqual({ side: 'top', along: 2_000 });
    expect(nearestWall(ROOM, { x: 3_600, y: 900 })).toEqual({ side: 'right', along: 900 });
    expect(centredAt(ROOM, door('top', 0), 'left', 10).at_mm).toBe(0);
    expect(centredAt(ROOM, door('top', 0), 'left', 9_000).at_mm).toBe(4_267 - 900);
    expect(usually(ROOM, 'bottom', { kind: 'door', ...USUAL.door }).at_mm).toBe(3_658 - 1_050);
    expect(kept({ ...ROOM, width_mm: 2_400 }, win('top', 2_000)).at_mm).toBe(900);
  });
  it('reads a typed distance, and says how far it can go', () => {
    const o = door('top', 0);
    expect(distance(ROOM, o, { ft: '2', in: '' })).toEqual({ mm: 610 });
    expect(distance(ROOM, o, { ft: '', in: '6' })).toEqual({ mm: 152 });
    expect(distance(ROOM, o, { ft: '', in: '' })).toHaveProperty('error');
    expect(distance(ROOM, o, { ft: '2', in: '12' })).toHaveProperty('at', 'in');
    expect(distance(ROOM, o, { ft: '11', in: '' })).toHaveProperty(
      'error',
      'This door can start at most 9 feet 0.6 inches from this corner',
    );
    // The very end of the wall, as the page writes it, can be typed back.
    expect(distance(ROOM, o, feet(3_658 - 900))).toEqual({ mm: 2_758 });
  });
  it('finds two openings in one place', () => {
    expect(clash([door('top', 0), win('top', 900)])).toBeNull();
    expect(clash([door('top', 0), win('top', 800)])).toMatch(/same place on the top wall/);
    expect(clash([door('top', 0), win('left', 0)])).toBeNull();
  });
});

describe('a room of a plan', () => {
  it('comes with its own size and openings, and is not called measured', () => {
    const [r, ...more] = roomsIn(recordedRoom().versions[0]!.scene);
    expect(more).toEqual([]);
    expect(r).toMatchObject({ ...ROOM, measured: false });
    expect(r!.openings.map((o) => o.kind).sort()).toEqual(['door', 'window']);
    expect(clash(r!.openings)).toBeNull();
  });
});

describe('the form', () => {
  let root: Root;
  let host: HTMLDivElement;
  const show = async (node: ReactNode) => {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(() => Promise.resolve(root.render(node)));
  };
  afterEach(async () => {
    await act(() => Promise.resolve(root.unmount()));
    host.remove();
    vi.restoreAllMocks();
  });
  const button = (name: string) =>
    [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!;
  const press = (name: string) => act(() => Promise.resolve(button(name).click()));
  const field = (name: string) =>
    document.getElementById(
      [...host.querySelectorAll('label')].find((l) => l.textContent === name)!.htmlFor,
    ) as HTMLInputElement;
  const type = (name: string, value: string) =>
    act(() => {
      const input = field(name);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return Promise.resolve();
    });
  const key = (k: string) =>
    act(() => {
      host
        .querySelector('[role="slider"]')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
      return Promise.resolve();
    });
  const place = () => host.querySelector('[role="slider"]')!.getAttribute('aria-valuetext');

  it('works with the keyboard and by typing, and holds back a plan with a wrong distance', async () => {
    const onStart = vi.fn();
    await show(<StartRoom busy={false} onStart={onStart} />);
    expect(host.querySelector('svg[role="group"]')).toBeNull();
    await type('Width, feet', '12');
    await type('Width, inches', '65');
    // Said at once, under the inches, and not under the feet.
    const box = (label: string) =>
      [...host.querySelectorAll('label')].find((l) => l.textContent === label)!.control!;
    expect(box('Width, inches').getAttribute('aria-invalid')).toBe('true');
    expect(box('Width, feet').getAttribute('aria-invalid')).not.toBe('true');
    expect(host.textContent).toContain('Use inches below 12');
    await type('Width, inches', '');
    await type('Length, feet', '14');
    await press('Left');
    await key('Home');
    expect(place()).toBe('0 feet 0 inches from the top corner');
    await key('ArrowDown');
    await key('PageDown');
    expect(place()).toBe('1 feet 1 inches from the top corner');
    await type('Feet', '13');
    expect(host.textContent).toMatch(/can start at most 11 feet/);
    await press('Make my plan');
    expect(onStart).not.toHaveBeenCalled();
    await type('Feet', '2');
    await press('Window');
    await press('Left');
    await type('Feet', '2');
    expect(host.textContent).toMatch(/same place on the left wall/);
    await press('Make my plan');
    expect(onStart).not.toHaveBeenCalled();
    await press('Top');
    await press('Make my plan');
    expect(onStart).toHaveBeenCalledWith(
      'My bedroom is 3658 mm by 4267 mm. I need a queen bed and a wardrobe with drawers and hinged doors. Budget Rs 3,00,000. The door on the left wall is 635 mm from the top corner. The window on the top wall is 1079 mm from the left corner.',
    );
    await press('Take the window off the drawing');
    await press('Door');
    await press('Take the door off the drawing');
    await press('Make my plan');
    expect(onStart.mock.lastCall![0]).not.toMatch(/door on/);
  });
});

it('keeps the sentence it always wrote when nothing is placed', () => {
  expect(openingWords([])).toBe('');
  expect(
    startWords({
      needs: [],
      budget: null,
      width: { ft: '12', in: '', mm: 3_650 },
      length: { ft: '14', in: '' },
    }),
  ).toBe('My bedroom is 3650 mm by 4267 mm.');
});
