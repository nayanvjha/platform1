// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** MB-06 FR-2 on the web: a click on a product opens its sheet. Every name is a TEST FIXTURE. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Konva draws to a real canvas, which jsdom has not got: what listens for a click is kept instead.
const konva = vi.hoisted(() => ({
  click: null as null | ((ev: object) => void),
}));
vi.mock('konva', () => {
  const answers: Record<string, unknown> = {
    scaleX: 1,
    x: 0,
    y: 0,
    width: 800,
    height: 600,
    getChildren: [],
    nodes: [],
    find: [],
  };
  const named = (name: string) =>
    class {
      constructor() {
        return new Proxy(this, {
          get: (_t, k) => (what: unknown, fn: unknown) => {
            if (name === 'Stage' && k === 'on' && what === 'click tap')
              konva.click = fn as typeof konva.click;
            return typeof k === 'string' && k in answers ? answers[k] : undefined;
          },
        });
      }
    };
  return { default: new Proxy({}, { get: (_t, k) => named(String(k)) }) };
});
const client = vi.hoisted(() => ({
  readDocument: vi.fn(),
  readProduct: vi.fn(),
  readMoodboardProducts: vi.fn(),
  sendOps: vi.fn(),
}));
vi.mock('./canvas-client', async (real) => ({ ...(await real<object>()), ...client }));
vi.mock('./realtime', async (real) => ({
  ...(await real<object>()),
  useRealtimeCanvas: () => ({
    status: 'off',
    access: 'edit',
    others: [],
    unsynced: 0,
    send: vi.fn(),
    setPresence: vi.fn(),
  }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { CanvasEditor } from './CanvasEditor';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const el = (n: number, type: string, props: object) => ({
  id: id(n),
  parent_id: null,
  type,
  z: n,
  x: 0,
  y: 0,
  w: 100,
  h: 40,
  rotation: 0,
  locked: false,
  props,
});
const ELEMENTS = [
  el(2, 'product', { product_id: id(50), name: 'TEST sofa' }),
  el(3, 'text', { text: 'Hello', size: 'm', colour: 'ink' }),
];
let host: HTMLDivElement;
let root: Root;
const tick = () => act(() => new Promise((r) => setTimeout(r, 20)));
const open = async (products: boolean) => {
  act(() => root.render(<CanvasEditor id={id(1)} interior features={{ products, edit: true }} />));
  await tick();
  await tick();
};
const clickOn = async (n: number, shiftKey = false) => {
  act(() =>
    konva.click!({
      evt: { button: 0, shiftKey },
      target: { findAncestor: () => ({ id: () => id(n) }) },
    }),
  );
  await tick();
};
const sheet = () => host.querySelector('[data-testid=product-sheet]');

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client.readDocument.mockResolvedValue({
    ok: true,
    data: {
      document: { title: 'TEST room', role: 'owner', project_id: null, version: 1 },
      elements: ELEMENTS,
    },
  });
  client.readProduct.mockResolvedValue({ ok: false, status: 0, code: 'NETWORK', details: {} });
  client.sendOps.mockReturnValue(new Promise(() => undefined));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

it('a click on a product opens its sheet; a click on anything else puts it away', async () => {
  await open(true);
  await clickOn(3);
  expect(sheet()).toBeNull();
  await clickOn(2);
  expect(sheet()!.querySelector('h2')!.textContent).toBe('TEST sofa');
  expect(client.readProduct).toHaveBeenCalledWith(id(50));
  await clickOn(3);
  expect(sheet()).toBeNull();
});

it('choosing several with Shift opens none, and Close leaves the product selected', async () => {
  await open(true);
  await clickOn(3);
  await clickOn(2, true);
  expect(sheet()).toBeNull();
  await clickOn(2);
  await act(async () => {
    [...sheet()!.querySelectorAll('button')].find((b) => b.textContent === 'Close')!.click();
    await Promise.resolve();
  });
  expect(sheet()).toBeNull();
  expect(host.querySelector('[data-testid=canvas-selection-bar]')).not.toBeNull();
});

it('opens nothing while the product switch is off', async () => {
  await open(false);
  await clickOn(2);
  expect(sheet()).toBeNull();
});
