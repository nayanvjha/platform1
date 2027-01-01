// @vitest-environment jsdom
import { LOOKS_COPY as COPY, STYLE_SPECS, type AppFeatures } from '@tatva/contracts';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';
import { VastuSection } from './FineTuneMemory';
import { LooksPicker, PresetNote, VastuFacing, BudgetFeel, useRoomOptions } from './Looks';
import { LooksPage } from './LooksPage';
import type { WorkspaceCtx } from './WorkspaceFrame';
import { editRefusalOf } from './mask-model';

/** AI-03 on the web: the same looks, presets and room options as the phone. TEST FIXTURE data. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const push = vi.fn<(path: string) => void>();
const replace = vi.fn<(path: string) => void>();
const router = { push: (p: string) => push(p), replace: (p: string) => replace(p) };
vi.mock('next/navigation', () => ({ useRouter: () => router }));
let ctx: WorkspaceCtx;
vi.mock('./WorkspaceFrame', () => ({
  WorkspaceFrame: ({ children }: { children: (c: WorkspaceCtx) => unknown }) => children(ctx),
}));
const save = vi.fn<(id: string, body: object) => Promise<unknown>>();
const OPTIONS = { budget_band: null, wall_facing: null, vastu: null };
vi.mock('./workspace-client', async (orig) => ({
  ...(await orig<object>()),
  readPresets: () =>
    Promise.resolve({ ok: true, status: 200, data: { tested_styles: ['japandi'] } }),
  readRoomOptions: () => Promise.resolve({ ok: true, status: 200, data: OPTIONS }),
  saveRoomOptions: (id: string, body: object) => save(id, body),
}));

const features = (over: Record<string, string> = {}) =>
  ({
    flags: Object.fromEntries(
      Object.entries({
        ai_workspace: 'on',
        mvx_ai_looks: 'on',
        mvx_ai_designer_entry: 'on',
        ...over,
      }).map(([k, state]) => [k, { state, missing: [] }]),
    ),
  }) as unknown as AppFeatures;

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  // jsdom has no modal dialog.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  for (const f of [push, replace, save]) f.mockReset();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const step = (f: () => void) =>
  act(async () => {
    f();
    for (let i = 0; i < 6; i += 1) await new Promise((r) => setTimeout(r, 0));
  });
const draw = (n: ReactNode) => step(() => root.render(n));
const q = <T extends Element = HTMLElement>(s: string) => host.querySelector<T>(s);
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === name)!;

const items = STYLE_SPECS.map((s) => ({ id: `id-${s.slug}`, slug: s.slug })) as never;
const picker = (over: object = {}) => {
  const onChange = vi.fn();
  return {
    onChange,
    node: (
      <LooksPicker
        looks={{ tested: ['japandi'] }}
        load={{ state: 'ready', items, auto: null }}
        value={null}
        onChange={onChange}
        onRetry={() => undefined}
        readingDone={false}
        disabled={false}
        {...over}
      />
    ),
  };
};

describe('AI-03 web looks', () => {
  it('six looks, the tested one first; See all shows the early ones under their heading', async () => {
    await draw(picker().node);
    const cards = () => [...host.querySelectorAll('[data-look]:not([data-look="auto"])')];
    expect(cards()).toHaveLength(6);
    expect(cards()[0]!.getAttribute('data-look')).toBe('japandi');
    expect(cards()[0]!.hasAttribute('data-early')).toBe(false);
    await step(() => q('[data-looks-toggle]')!.click());
    expect(cards()).toHaveLength(15);
    expect(host.textContent).toContain(COPY.earlyTitle);
    expect(await seriousViolations(host)).toEqual([]);
  });

  it('a card opens the look; only Use this look chooses it', async () => {
    const p = picker();
    await draw(p.node);
    await step(() => q('[data-look="japandi"]')!.click());
    expect(p.onChange).not.toHaveBeenCalled();
    const detail = q('[data-look-detail="japandi"]')!;
    for (const h of [COPY.materials, COPY.furniture, COPY.lighting, COPY.india])
      expect(detail.textContent).toContain(h);
    await step(() => button(COPY.use).click());
    expect(p.onChange).toHaveBeenCalledWith('id-japandi');
  });

  it('when the library cannot be read the looks stay, and choosing waits', async () => {
    const p = picker({ load: { state: 'failed', items: [], auto: null } });
    await draw(p.node);
    expect(q('[data-styles-failed]')!.textContent).toContain(COPY.offline);
    await step(() => q('[data-look="japandi"]')!.click());
    await step(() => button(COPY.use).click());
    expect(p.onChange).not.toHaveBeenCalled();
  });

  it('the page opens signed out; Try it starts the guided flow with that look', async () => {
    ctx = { guest: true, features: features() } as unknown as WorkspaceCtx;
    await draw(<LooksPage />);
    await step(() => q('[data-look="japandi"]')!.click());
    await step(() => button(COPY.tryIt).click());
    expect(push).toHaveBeenCalledWith('/studio/ai/designer?look=japandi');
  });

  it('with the switch off the page leads to the usual start', async () => {
    ctx = { guest: true, features: features({ mvx_ai_looks: 'off' }) } as unknown as WorkspaceCtx;
    await draw(<LooksPage />);
    expect(replace).toHaveBeenCalledWith('/studio/ai/workspace');
    expect(q('[data-look]')).toBeNull();
  });
});

function Options() {
  const control = useRoomOptions('p1', 'k', true);
  return control ? (
    <>
      <BudgetFeel control={control} disabled={false} />
      <VastuSection
        on
        vastu={{ lines: [], footer: 'f' }}
        onChange={() => undefined}
        disabled={false}
        guided={control.options?.vastu}
        facing={<VastuFacing control={control} disabled={false} />}
      />
    </>
  ) : null;
}

describe('AI-03 web presets and room options', () => {
  it('a pooja room says what was chosen and what never changes', async () => {
    await draw(<PresetNote room="pooja" />);
    expect(host.textContent).toContain('Change anything.');
    expect(q('[data-preset-protected]')!.textContent).toBe(COPY.poojaProtected);
    await draw(<PresetNote room="living" />);
    expect(q('[data-preset-protected]')).toBeNull();
  });

  it('saves the budget feel and the wall direction, shows its lines and the note, and says a failure', async () => {
    save
      .mockResolvedValueOnce({ ok: true, status: 200, data: { ...OPTIONS, budget_band: 'mid' } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: {
          budget_band: 'mid',
          wall_facing: 'ne',
          vastu: { lines: ['TEST FIXTURE line'], note: 'TEST FIXTURE note', footer: 'f' },
        },
      })
      .mockResolvedValueOnce({ ok: false, status: 0, code: 'NETWORK', details: {} });
    await draw(<Options />);
    expect(host.textContent).not.toMatch(/₹|\bRs\b/);
    expect(q('[data-vastu-note]')!.textContent).toMatch(/guidance, not certification/);
    expect(host.textContent).toContain('No common Vastu guidance');
    await step(() => button('Mid').click());
    expect(save).toHaveBeenLastCalledWith('p1', { budget_band: 'mid' });
    await step(() => button('North-east').click());
    expect(save).toHaveBeenLastCalledWith('p1', { wall_facing: 'ne' });
    expect(q('[data-vastu-lines]')!.textContent).toBe('TEST FIXTURE line');
    // One answer: the room's own lines take the place of the general ones.
    expect(host.textContent).not.toContain('No common Vastu guidance');
    expect(q('[data-vastu-note]')!.textContent).toBe('TEST FIXTURE note');
    await step(() => button('Premium').click());
    expect(q('[data-budget-feel]')!.textContent).toContain('could not be saved');
  });

  it('a refused mask over a religious item says why', () => {
    expect(
      editRefusalOf({
        ok: false,
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { issues: [{ path: '$.selection', rule: 'sacred_object' }] },
      } as never).text,
    ).toBe(COPY.sacredRefused);
  });
});
