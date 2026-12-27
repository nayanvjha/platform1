// @vitest-environment jsdom
import { scene } from '@tatva/core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';

/** MB-08 on the web, on made-up answers: no model is called. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const client = vi.hoisted(() => ({
  latestAssist: vi.fn(),
  importCandidates: vi.fn(),
  startAssist: vi.fn(),
  readAssist: vi.fn(),
  previewAssist: vi.fn(),
  applyAssist: vi.fn(),
}));
const ai = vi.hoisted(() => ({ readAiStatus: vi.fn(), giveAiConsent: vi.fn() }));
vi.mock('./canvas-client', async (real) => ({ ...(await real<object>()), ...client }));
vi.mock('@/components/ai-helpers/ai-client', async (real) => ({
  ...(await real<object>()),
  ...ai,
}));
const { AssistDialog } = await import('./AssistDialog');

const CANVAS_PALETTE = {
  ink: '#111',
  muted: '#222',
  accent: '#333',
  sage: '#444',
  clay: '#555',
  sand: '#666',
  sky: '#777',
  rose: '#888',
  white: '#fff',
  paper: '#fff',
  badgeBg: '#000',
  badgeFg: '#eee',
};
const ok = (data: unknown) => ({ ok: true, status: 200, data });
const run = {
  run_id: 'r1',
  brief: { room: 'living' },
  status: 'done',
  message: 'Ready',
  directions: ['Sand and oak', 'Olive and cane'].map((name) => ({
    name,
    palette: [{ hex: '#c8b89a', name: 'Sand' }],
    materials: ['oak'],
    furniture: ['sofa'],
    why: 'Built from your brief.',
    picks: { saves: ['s1'], products: [] },
  })),
  applied_direction: null,
};
const status = (required: boolean, remaining = 7) =>
  ok({
    consent: { required, notice_id: 'n1' },
    capabilities: { moodboard: { enabled: true, remaining, reset_at: '2027-01-01T06:00:00Z' } },
  });
let root: Root;
let box: HTMLElement;
const onApplied = vi.fn();
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const render = async (saved = true) => {
  act(() =>
    root.render(
      <AssistDialog docId="d" version={4} saved={saved} onApplied={onApplied} onClose={vi.fn()} />,
    ),
  );
  await settle();
};
const button = (name: RegExp) =>
  [...box.querySelectorAll('button')].find((b) =>
    name.test(b.getAttribute('aria-label') ?? b.textContent ?? ''),
  );
const press = async (name: RegExp) => {
  act(() => button(name)!.click());
  await settle();
};
beforeEach(() => {
  vi.clearAllMocks();
  box = document.createElement('div');
  document.body.append(box);
  root = createRoot(box);
  client.latestAssist.mockResolvedValue(ok({ run: null }));
  client.importCandidates.mockResolvedValue(ok({ data: [{ id: 's1', title: 'TEST save' }] }));
  client.startAssist.mockResolvedValue(ok({ run_id: 'r1' }));
  client.readAssist.mockResolvedValue(ok(run));
  client.previewAssist.mockResolvedValue(
    ok({ items: [{ x: 0, y: 0, w: 9, h: 9, name: 'Sand', hex: '#c8b89a', picture_url: null }] }),
  );
  client.applyAssist.mockResolvedValue(ok({ version: 5, elements: [{ id: 'e1' }] }));
  ai.readAiStatus.mockResolvedValue(status(false));
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
});

it("another room starts from that room's saves, until the person has chosen for themselves", async () => {
  const saves = (from: string) =>
    ok({ data: [1, 2].map((n) => ({ id: from + n, title: from + n })) });
  client.importCandidates.mockImplementation((_d: string, _t: string, room: string) =>
    Promise.resolve(saves(room)),
  );
  const room = async (value: string) => {
    const select = box.querySelector('select')!;
    act(() => {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
  };
  const chosen = () =>
    [...box.querySelectorAll('label')]
      .filter((l) => /\d$/.test(l.textContent ?? '') && l.querySelector('input')?.checked)
      .map((l) => l.textContent);
  await render();
  expect(chosen()).toEqual(['living1', 'living2']);
  await room('kitchen');
  expect(chosen()).toEqual(['kitchen1', 'kitchen2']);
  act(() =>
    [...box.querySelectorAll('label')]
      .find((l) => l.textContent === 'kitchen1')!
      .querySelector('input')!
      .click(),
  );
  await room('bedroom');
  expect(chosen()).toEqual(['kitchen2']);
});

it('asks, previews without writing, and applies only on Apply', async () => {
  await render();
  expect(client.importCandidates).toHaveBeenCalledWith('d', 'boards', 'living');
  expect(await seriousViolations(box)).toEqual([]);
  await press(/^Suggest \(/);
  expect(client.startAssist.mock.calls[0]![1]).toEqual({
    brief: { room: 'living' },
    save_item_ids: ['s1'],
  });
  expect(box.querySelectorAll('[data-testid="assist-direction"]')).toHaveLength(2);
  await press(/^Preview Olive/);
  expect(client.previewAssist).toHaveBeenCalledWith('d', 'r1', 1);
  expect(await seriousViolations(box)).toEqual([]);
  await press(/^Discard/);
  expect(client.applyAssist).not.toHaveBeenCalled();
  await press(/^Preview Olive/);
  await press(/^Apply direction/);
  expect(client.applyAssist).toHaveBeenCalledWith('d', 'r1', 1, 4);
  expect(onApplied).toHaveBeenCalledWith([{ id: 'e1' }], 5);
});

it('consent, the limit, a failed run and unsaved changes each stop it with a reason', async () => {
  ai.readAiStatus.mockResolvedValue(status(true));
  await render();
  expect(button(/^Suggest \(/)).toBeUndefined();
  ai.giveAiConsent.mockResolvedValue(ok({}));
  ai.readAiStatus.mockResolvedValue(status(false));
  await press(/^Agree and continue/);
  expect(ai.giveAiConsent).toHaveBeenCalledWith('n1');
  client.startAssist.mockResolvedValue({
    ok: false,
    status: 429,
    code: 'AI_LIMIT_REACHED',
    details: { reset_at: '2027-01-01T06:00:00Z' },
  });
  await press(/^Suggest \(/);
  expect(box.textContent).toContain('It resets on 1 Jan 2027');
  act(() => root.unmount());
  root = createRoot(box);
  client.latestAssist.mockResolvedValue(
    ok({ run: { ...run, status: 'failed', message: 'nothing was used.', directions: [] } }),
  );
  await render();
  expect(box.querySelector('[role="alert"]')!.textContent).toContain('nothing was used');
  act(() => root.unmount());
  root = createRoot(box);
  client.latestAssist.mockResolvedValue(ok({ run }));
  await render(false);
  await press(/^Preview Sand/);
  await press(/^Apply direction/);
  expect(client.applyAssist).not.toHaveBeenCalled();
});

it('every item from a suggestion says so in exports and on a shared page', () => {
  const el = (type: string, props: object) =>
    ({
      id: 'a',
      type,
      parent_id: null,
      z: 1,
      x: 0,
      y: 0,
      w: 160,
      h: 200,
      rotation: 0,
      props,
    }) as never;
  const svg = (e: never) =>
    scene.canvasSvg(
      [e],
      { x: 0, y: 0, w: 200, h: 200 },
      { scale: 1, images: new Map(), palette: CANVAS_PALETTE },
    );
  const props = { hex: '#c8b89a', name: 'Sand' };
  expect(svg(el('swatch', { ...props, suggested: 'tatva_ai' }))).toContain('Tatva AI suggestion');
  expect(svg(el('swatch', props))).not.toContain('Tatva AI suggestion');
  const both = svg(el('image', { suggested: 'tatva_ai', made_with_ai: true }));
  expect(both).toContain('Made with Tatva AI');
  expect(both).toContain('Tatva AI suggestion');
});
