// @vitest-environment jsdom
import { scene } from '@tatva/core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';

/** MB-05 on the web. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const client = vi.hoisted(() => ({ readPalettes: vi.fn(), pictureColours: vi.fn() }));
vi.mock('./canvas-client', async (real) => ({ ...(await real<object>()), ...client }));
const { colourRowOps, PaletteDialog, RecolourBar, recoloured } = await import('./PaletteDialog');

const COLOURS = [
  { hex: '#e9dfcf', family: 'Cream' },
  { hex: '#55604a', family: 'Olive' },
];
const el = (id: string, type: string, props: object) =>
  ({
    id,
    type,
    parent_id: null,
    z: 1,
    x: 0,
    y: 0,
    w: 9,
    h: 9,
    rotation: 0,
    props,
  }) as unknown as scene.SceneElement;
let root: Root;
let box: HTMLElement;
beforeEach(() => {
  box = document.createElement('div');
  document.body.append(box);
  root = createRoot(box);
  client.readPalettes.mockResolvedValue({
    ok: true,
    data: { palettes: [{ id: 'japandi', name: 'Japandi', kind: 'style', colours: COLOURS }] },
  });
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
});
const press = (name: string) =>
  act(async () => {
    [...box.querySelectorAll('button')].find((b) => b.textContent === name)!.click();
    await new Promise((r) => setTimeout(r, 0));
  });

it('a palette is chosen, added and used to recolour; a photo gives its measured colours', async () => {
  const onAdd = vi.fn();
  const onRecolour = vi.fn();
  client.pictureColours.mockResolvedValue({
    ok: true,
    data: { colours: [{ hex: '#7d5d2e', family: 'Brown', weight: 1 }], from: 'measured' },
  });
  await act(async () => {
    root.render(
      <PaletteDialog
        docId="d"
        one={el('i', 'image', {})}
        onAdd={onAdd}
        onFinish={() => {}}
        onRecolour={onRecolour}
        onClose={() => {}}
      />,
    );
    await Promise.resolve();
  });
  act(() => box.querySelector<HTMLInputElement>('input[type=radio]')!.click());
  await press('Recolour moodboard');
  expect(onRecolour).toHaveBeenCalledWith('Japandi', [
    { hex: '#e9dfcf', name: 'Cream' },
    { hex: '#55604a', name: 'Olive' },
  ]);
  await press('Find colours in this photo');
  expect(box.textContent).toContain('Real paint can look different.');
  await press('Add to moodboard');
  expect(onAdd.mock.calls[0]![0]).toHaveLength(1);
  expect(await seriousViolations(box)).toEqual([]);
});

it('the preview lays new colours over the scene and leaves the document alone', () => {
  const sc = new Map<string, scene.SceneElement>([
    ['s', el('s', 'shape', { fill: '#6f7a5c' })],
    ['i', el('i', 'image', { file_id: 'f' })],
  ]);
  const plan = scene.recolour(
    [...sc.values()],
    COLOURS.map((c) => ({ hex: c.hex, name: c.family })),
    { sage: '#6f7a5c', white: '#ffffff', ink: '#111111' },
  );
  const seen = recoloured(sc, plan);
  expect(seen.get('s')!.props.fill).toBe('#55604a');
  expect(seen.get('i')).toBe(sc.get('i'));
  expect(sc.get('s')!.props.fill).toBe('#6f7a5c');
  act(() =>
    root.render(
      <RecolourBar
        name="Japandi"
        plan={{ ...plan, kept: 3 }}
        onApply={() => {}}
        onCancel={() => {}}
      />,
    ),
  );
  expect(box.textContent).toContain('1 item changes, 3 locked items kept');
  expect(colourRowOps({ x: 1, y: 2 }, COLOURS, 4, () => 'n')).toHaveLength(3);
});
