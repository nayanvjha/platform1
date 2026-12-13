// @vitest-environment jsdom
import type { ReferenceAnalysis, WorkspaceProject, WorkspaceReference } from '@tatva/contracts';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemberResult } from '@/lib/member-api';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';
import { CollagePlacer } from './CollagePlacer';
import {
  arrowMove,
  clampPlacement,
  defaultPlacement,
  movePlacement,
  resizePlacement,
  withPercent,
} from './collage-model';
import { EditBar, editBarState } from './EditBar';
import { REFS_NOTE_KEY, ReferenceSlots, type ReferenceControl } from './ReferenceSlots';
import { REFERENCE_TOOLS_COPY } from './reference-tools-copy';

/**
 * AHS-P06.5: role chips on reference pictures, the collage placer (pointer, arrow keys, typed
 * percentages) and the place toggle. Ids and readings are TEST FIXTURES; nothing is uploaded.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const analysis: ReferenceAnalysis = {
  palette: ['#f2ead8', '#8a5a3b'],
  materials: ['light-oak'],
  furniture: ['low-sofa'],
  lighting: ['warm'],
  style_words: ['calm'],
  style_match: null,
  composition: { view: 'wide', height: 'eye_level' },
  mood: ['calm'],
  contains_people: false,
  contains_text: false,
  contains_logo_or_brand: false,
  refusal: null,
  notes: [],
  flags: { injection_suspected: false },
};
const ref = (n: number, over: Partial<WorkspaceReference> = {}): WorkspaceReference => ({
  id: ID(50 + n),
  file_id: ID(60 + n),
  role: 'style',
  status: 'ready',
  analysis,
  created_at: '2026-12-13T10:00:00.000Z',
  ...over,
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  window.localStorage.setItem(REFS_NOTE_KEY, '1');
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  window.localStorage.clear();
});
const flush = async (n = 6) => {
  for (let i = 0; i < n; i += 1) await act(() => Promise.resolve());
};

function control(items: WorkspaceReference[]) {
  const ok: MemberResult<WorkspaceProject> = {
    ok: true,
    status: 200,
    data: {} as WorkspaceProject,
  };
  const gone: MemberResult<unknown> = { ok: true, status: 204, data: undefined };
  const patch = vi.fn((_id: string, _body: unknown): Promise<MemberResult<WorkspaceProject>> =>
    Promise.resolve(ok),
  );
  const c: ReferenceControl = {
    items,
    state: 'on',
    max: 3,
    add: vi.fn(() => Promise.resolve(ok)),
    patch,
    remove: vi.fn(() => Promise.resolve(gone)),
  };
  return { c, patch };
}

describe('collage model (AHS-P06.5)', () => {
  it('keeps the box inside the picture and at least the minimum size', () => {
    expect(clampPlacement({ x: 0.9, y: -1, w: 0.3, h: 0.001 })).toEqual({
      x: 0.7,
      y: 0,
      w: 0.3,
      h: 0.02,
    });
    expect(movePlacement({ x: 0.1, y: 0.1, w: 0.3, h: 0.3 }, 5, 5)).toEqual({
      x: 0.7,
      y: 0.7,
      w: 0.3,
      h: 0.3,
    });
    expect(resizePlacement({ x: 0.6, y: 0.6, w: 0.3, h: 0.3 }, 1, 1)).toEqual({
      x: 0.6,
      y: 0.6,
      w: 0.4,
      h: 0.4,
    });
  });
  it('starts centred with the item proportions on screen', () => {
    const p = defaultPlacement(4 / 3, 1);
    expect(p.w).toBe(0.3);
    expect(p.h).toBe(0.4);
    expect(p.x).toBe(0.35);
    expect(p.y).toBe(0.3);
  });
  it('maps arrow keys to 1 percent steps and 5 with Shift', () => {
    expect(arrowMove('ArrowRight', false)).toEqual([0.01, 0]);
    expect(arrowMove('ArrowUp', true)).toEqual([0, -0.05]);
    expect(arrowMove('Enter', false)).toBeNull();
  });
  it('applies typed percentages and ignores anything that is not a number', () => {
    const p = { x: 0.1, y: 0.1, w: 0.3, h: 0.3 };
    expect(withPercent(p, 'x', '25')).toEqual({ ...p, x: 0.25 });
    expect(withPercent(p, 'x', '25%')).toEqual({ ...p, x: 0.25 });
    expect(withPercent(p, 'x', 'abc')).toBe(p);
    expect(withPercent(p, 'w', '')).toBe(p);
    // A width that no longer fits moves the box back inside.
    expect(withPercent({ x: 0.6, y: 0.1, w: 0.3, h: 0.3 }, 'w', '80')).toEqual({
      x: 0.2,
      y: 0.1,
      w: 0.8,
      h: 0.3,
    });
  });
});

function Placer({ onValue }: { onValue: (p: unknown) => void }) {
  const [v, setV] = useState({ x: 0.35, y: 0.3, w: 0.3, h: 0.4 });
  return (
    <CollagePlacer
      src="/photo.jpg"
      alt="Living room, version 2"
      itemSrc="/item.png"
      itemAlt="Inspiration photo 1"
      value={v}
      onChange={(n) => {
        setV(n);
        onValue(n);
      }}
    />
  );
}

describe('CollagePlacer (AHS-P06.5)', () => {
  it('moves with the arrow keys and announces the place', () => {
    const seen = vi.fn();
    act(() => root.render(<Placer onValue={seen} />));
    const box = host.querySelector<HTMLElement>('[data-collage-box]')!;
    expect(box.tabIndex).toBe(0);
    expect(box.getAttribute('aria-label')).toBe(REFERENCE_TOOLS_COPY.box_label);
    act(() => {
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    act(() => {
      box.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true }),
      );
    });
    expect(seen).toHaveBeenLastCalledWith({ x: 0.36, y: 0.35, w: 0.3, h: 0.4 });
    expect(host.querySelector('[data-collage-where]')!.textContent).toBe(
      'left 36%, top 35%, width 30%, height 40%',
    );
    expect(box.style.left).toBe('36%');
  });

  it('takes typed percentages for every side', () => {
    const seen = vi.fn();
    act(() => root.render(<Placer onValue={seen} />));
    const input = (k: string) =>
      host.querySelector<HTMLInputElement>(`input[data-collage-field="${k}"]`)!;
    const type = (k: string, v: string) =>
      act(() => {
        const el = input(k);
        const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
        desc.set?.call(el, v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    type('x', '10');
    type('y', '50');
    type('w', '25');
    type('h', '20');
    expect(seen).toHaveBeenLastCalledWith({ x: 0.1, y: 0.5, w: 0.25, h: 0.2 });
    // Each field has a visible label.
    for (const k of ['x', 'y', 'w', 'h'])
      expect(host.querySelector(`label[for="${input(k).id}"]`)).not.toBeNull();
  });

  it('says it is a Tatva AI visual idea and has no serious accessibility problem', async () => {
    act(() => root.render(<Placer onValue={() => undefined} />));
    expect(host.textContent).toContain('Tatva AI visual idea');
    expect(host.textContent).not.toMatch(/—/);
    expect(await seriousViolations(host)).toEqual([]);
  });
});

describe('ReferenceSlots role chips (AHS-P06.5)', () => {
  it('off: the role select as before, no chips', async () => {
    const { c } = control([ref(1)]);
    act(() => root.render(<ReferenceSlots control={c} disabled={false} online />));
    await flush();
    expect(host.querySelector('select')).not.toBeNull();
    expect(host.querySelectorAll('[role="radio"]').length).toBe(0);
  });

  it('on: chips in photo-tool order; choosing Material patches the role once', async () => {
    const { c, patch } = control([ref(1)]);
    act(() => root.render(<ReferenceSlots control={c} disabled={false} online roleChips />));
    await flush();
    expect(host.querySelector('select')).toBeNull();
    const radios = [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios.map((r) => r.textContent)).toEqual([
      'Style',
      'Material',
      'Furniture',
      expect.any(String),
      expect.any(String),
      expect.any(String),
    ]);
    expect(radios[0]!.getAttribute('aria-checked')).toBe('true');
    act(() => radios[1]!.click());
    await flush();
    expect(patch).toHaveBeenCalledTimes(1);
    expect(patch).toHaveBeenCalledWith(ID(51), { role: 'material' });
    act(() => radios[0]!.click());
    await flush();
    // The current role again sends nothing.
    expect(patch).toHaveBeenCalledTimes(1);
  });
});

describe('EditBar place toggle (AHS-P06.5)', () => {
  const state = editBarState({
    editsState: 'on',
    online: true,
    submitting: false,
    busy: false,
    kind: 'add',
    hasSelection: true,
    instruction: 'this chair here',
    uses: null,
  });
  const bar = (placeItem: { on: boolean; onChange: (on: boolean) => void } | null) => (
    <EditBar
      state={state}
      kind="add"
      onKind={() => undefined}
      instruction="this chair here"
      onInstruction={() => undefined}
      max={1000}
      references={[ref(1, { role: 'furniture' })]}
      referenceId={ID(51)}
      onReference={() => undefined}
      error={null}
      onApply={() => undefined}
      onCancel={() => undefined}
      placeItem={placeItem}
    />
  );
  it('is absent unless given, and turns placing on', () => {
    act(() => root.render(bar(null)));
    expect(host.querySelector('[data-edit-place]')).toBeNull();
    const onChange = vi.fn();
    act(() => root.render(bar({ on: false, onChange })));
    const box = host.querySelector<HTMLInputElement>('[data-edit-place] input')!;
    expect(host.querySelector('[data-edit-place]')!.textContent).toContain(
      REFERENCE_TOOLS_COPY.place_toggle,
    );
    act(() => box.click());
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
