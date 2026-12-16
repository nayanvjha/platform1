// @vitest-environment jsdom
import type { CanvasSlotFillResult, CanvasTemplate } from '@tatva/contracts';
import { scene } from '@tatva/core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';

/** SMC-02: the gallery, the page size tiles and the fill flow. Every id and name is a TEST FIXTURE. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const client = vi.hoisted(() => ({
  listTemplates: vi.fn(),
  readTemplate: vi.fn(),
  fillFromBoard: vi.fn(),
  listBoards: vi.fn(),
  templateFileSrc: (t: string, f: string) => `/t/${t}/${f}`,
}));
vi.mock('../canvas-client', () => client);

import { PageSizeTiles } from './PageSizeTiles';
import { TemplateGallery } from './TemplateGallery';
import { TemplatesPanel } from './TemplatesPanel';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const t = (n: number, title: string, o: Partial<CanvasTemplate> = {}): CanvasTemplate => ({
  id: id(n),
  title,
  category: 'living',
  styles: [{ slug: 'japandi', name: 'Japandi' }],
  room_types: ['living'],
  page: scene.artboard('a4'),
  slot_count: 1,
  ...o,
});
const LIST = [
  t(1, 'Calm living room'),
  t(2, 'Warm kitchen', { category: 'kitchen', room_types: ['kitchen'] }),
];
const ok = (data: unknown) => Promise.resolve({ ok: true, data });
const board = { id: id(9), name: 'My board' } as never;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client.listTemplates.mockReturnValue(ok({ data: LIST }));
  client.listBoards.mockReturnValue(ok({ data: [board], next_cursor: null }));
  client.readTemplate.mockImplementation((x: string) =>
    ok({
      template: LIST.find((l) => l.id === x),
      elements: [
        {
          id: id(5),
          type: 'frame',
          parent_id: null,
          z: 1,
          x: 0,
          y: 0,
          w: 100,
          h: 100,
          rotation: 0,
          props: { slot: { kind_hint: 'image', order: 0 } },
          locked: false,
          version: 1,
          file_id: null,
        },
      ],
    }),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});
/** Runs something and lets the answers it started arrive. */
const settle = (run: () => void) =>
  act(() => {
    run();
    return Promise.resolve();
  });
const show = (el: React.ReactNode) => settle(() => root.render(el));
const button = (name: string | RegExp) => {
  const b = [...host.querySelectorAll('button')].find((x) => {
    const words = x.getAttribute('aria-label') ?? x.textContent ?? '';
    return typeof name === 'string' ? words === name : name.test(words);
  });
  if (!b) throw new Error(`no button ${String(name)}`);
  return b;
};
const press = (name: string | RegExp) => settle(() => button(name).click());
const pick = (label: string, value: string) =>
  settle(() => {
    const s = [...host.querySelectorAll('label')]
      .find((l) => l.textContent?.startsWith(label))!
      .querySelector('select')!;
    s.value = value;
    s.dispatchEvent(new Event('change', { bubbles: true }));
  });
const cards = () => [...host.querySelectorAll('[data-testid="template-grid"] button')];

describe('the gallery', () => {
  const gallery = (o: Partial<Parameters<typeof TemplateGallery>[0]> = {}) => (
    <TemplateGallery
      boards={[board]}
      board={null}
      onBoard={() => undefined}
      use={() => Promise.resolve(null)}
      {...o}
    />
  );

  it('names each card, filters, and clears when nothing matches', async () => {
    await show(gallery());
    expect(cards().map((c) => c.getAttribute('aria-label'))).toEqual([
      'Calm living room, Living room, A4 (210 x 297 mm)',
      'Warm kitchen, Kitchen, A4 (210 x 297 mm)',
    ]);
    await pick('Room', 'kitchen');
    expect(cards()).toHaveLength(1);
    await pick('Kind', 'living');
    expect(host.textContent).toContain('No templates match.');
    await press('Clear filters');
    expect(cards()).toHaveLength(2);
    expect(await seriousViolations(host)).toEqual([]);
  });

  it('says so when there is no template yet, and offers no dead choice', async () => {
    client.listTemplates.mockReturnValue(ok({ data: [] }));
    await show(gallery());
    expect(host.textContent).toContain('Templates are on their way.');
    expect(host.querySelectorAll('button, select, input')).toHaveLength(0);
  });

  it('offers another try when the list fails', async () => {
    client.listTemplates.mockResolvedValueOnce({ ok: false, status: 500, code: 'X' });
    await show(gallery());
    expect(host.textContent).toContain('could not load');
    await press('Try again');
    expect(cards()).toHaveLength(2);
  });

  it('asks for the board order the member chose', async () => {
    const onBoard = vi.fn();
    await show(gallery({ onBoard }));
    await pick('Closest to my board', id(9));
    expect(onBoard).toHaveBeenCalledWith(id(9));
    await show(gallery({ onBoard, board: id(9) }));
    expect(client.listTemplates).toHaveBeenLastCalledWith(id(9));
  });

  it('opens a preview with its places, uses the template, and shows a refusal', async () => {
    const use = vi.fn().mockResolvedValue('Pick a project first.');
    await show(gallery({ use }));
    await press(/^Calm living room/);
    expect(host.querySelector('dialog')!.open).toBe(true);
    expect(host.querySelector('dialog')!.textContent).toContain('Places for 1 picture');
    expect(host.querySelector('dialog svg')).not.toBeNull();
    await press('Use this template');
    expect(use).toHaveBeenCalledWith(LIST[0]);
    expect(host.querySelector('dialog')!.textContent).toContain('Pick a project first.');
  });

  it('moves between cards with the arrow keys', async () => {
    await show(gallery());
    (cards()[0] as HTMLElement).focus();
    const key = (k: string) =>
      settle(() => {
        document.activeElement!.dispatchEvent(
          new KeyboardEvent('keydown', { key: k, bubbles: true }),
        );
      });
    await key('ArrowRight');
    expect(document.activeElement).toBe(cards()[1]);
    await key('ArrowLeft');
    expect(document.activeElement).toBe(cards()[0]);
  });
});

describe('filling from a board', () => {
  const PLAN: CanvasSlotFillResult = {
    assignments: [{ slot_id: id(5), item_id: id(6) }],
    slots_left: 2,
    result: null,
  };
  const props = {
    docId: id(8),
    projectId: null,
    places: true,
    saved: true,
    live: false,
    undoable: false,
    onFilled: vi.fn(),
    onUndo: vi.fn(),
    use: () => Promise.resolve(null),
    onClose: () => undefined,
  };
  const DONE = { ...PLAN, result: { version: 2, merged: false, elements: [] } };

  it('says what would happen first, writes only on Fill, then offers Keep or Undo', async () => {
    client.fillFromBoard.mockImplementation((_d: string, _b: string, apply: boolean) =>
      ok(apply ? DONE : PLAN),
    );
    await show(<TemplatesPanel {...props} />);
    await pick('Board', id(9));
    expect(client.fillFromBoard.mock.calls).toEqual([[id(8), id(9), false]]);
    expect(host.textContent).toContain(
      '1 place will be filled and 2 will stay as they are. Nothing has changed yet.',
    );
    expect(props.onFilled).not.toHaveBeenCalled();
    await press('Fill from board');
    expect(client.fillFromBoard).toHaveBeenLastCalledWith(id(8), id(9), true);
    expect(props.onFilled).toHaveBeenCalledWith(DONE);
    await show(<TemplatesPanel {...props} undoable />);
    expect(await seriousViolations(host)).toEqual([]);
    await press('Undo');
    expect(props.onUndo).toHaveBeenCalledTimes(1);
  });

  it('stops offering Undo once something else has changed', async () => {
    client.fillFromBoard.mockReturnValue(ok(DONE));
    await show(<TemplatesPanel {...props} />);
    await pick('Board', id(9));
    await press('Fill from board');
    await show(<TemplatesPanel {...props} undoable={false} />);
    expect(() => button('Undo')).toThrow();
  });

  it('waits for unsaved changes, and is off during live editing', async () => {
    await show(<TemplatesPanel {...props} saved={false} />);
    expect(host.textContent).toContain('Saving your changes first.');
    expect(host.querySelector<HTMLSelectElement>('section select')!.disabled).toBe(true);
    await show(<TemplatesPanel {...props} live />);
    expect(host.textContent).toContain('not available where live editing is on');
    expect(host.querySelector('section select')).toBeNull();
  });

  it('is absent from a canvas with no places', async () => {
    await show(<TemplatesPanel {...props} places={false} />);
    expect(host.querySelector('section')).toBeNull();
  });
});

describe('page sizes', () => {
  it('shows the chosen one, gives a named page and checks a custom size', async () => {
    const onPick = vi.fn();
    await show(<PageSizeTiles current={scene.artboard('a4', true)} onPick={onPick} />);
    expect(button('A4').getAttribute('aria-pressed')).toBe('true');
    // Pressing the page it already is keeps the way it is turned.
    await press('A4');
    expect(onPick).toHaveBeenLastCalledWith(scene.artboard('a4', true));
    await press('Square');
    expect(onPick).toHaveBeenLastCalledWith(scene.artboard('square'));
    await press('Custom');
    await press('Use this size');
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(
      'Width must be between 50 and 2000 mm',
    );
    expect(host.querySelector('input')!.getAttribute('aria-invalid')).toBe('true');
    expect(onPick).toHaveBeenCalledTimes(2);
    expect(await seriousViolations(host)).toEqual([]);
  });
});
