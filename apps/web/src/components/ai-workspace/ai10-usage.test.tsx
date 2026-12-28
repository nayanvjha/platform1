// @vitest-environment jsdom
import type { AiAllowanceEntry, WorkspaceRun } from '@tatva/contracts';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UsageView, withAllowance } from './ai-usage';
import { StageIndicator } from './StageIndicator';
import type { GenState } from './workspace-model';

// AI-10 on the web. Every value here is a TEST FIXTURE.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
let answers: Record<string, unknown> = {};
vi.mock('@/lib/member-api', async (original) => ({
  ...(await original<object>()),
  memberFetch: (path: string) =>
    Promise.resolve(answers[path] ?? { ok: false, status: 0, code: 'NETWORK', details: {} }),
}));
const ok = (data: unknown) => ({ ok: true, status: 200, data });
const entry = {
  capability: 'room_redesign',
  limit: 10,
  used: 10,
  remaining: 0,
  warn_at: 2,
  window_ends_at: '2027-01-14T06:00:00.000Z',
  next_free_at: '2027-01-14T06:00:00.000Z',
} as unknown as AiAllowanceEntry;

let root: Root;
let host: HTMLDivElement;
const show = async (node: ReactNode) => {
  await act(() => {
    root.render(node);
    return Promise.resolve();
  });
};
beforeEach(() => {
  answers = {};
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the usage page', () => {
  it('says what is used, when more comes, and what each run used', async () => {
    answers['/ai/allowance'] = ok({ capabilities: [entry] });
    answers['/ai/usage'] = ok({
      typical: [],
      runs: [
        { run_id: '1', capability: 'room_redesign', at: entry.next_free_at, use: 'used', uses: 1 },
        { run_id: '2', capability: 'room_edit', at: entry.next_free_at, use: 'returned', uses: 1 },
      ],
    });
    await show(<UsageView />);
    expect(host.textContent).toContain('You have used all 10 designs. More free up on 14 Jan.');
    expect(host.textContent).toContain('See my saved designs');
    // FR-2: few left is marked with an icon, not by colour alone.
    expect(host.querySelector('[data-usage-left] svg')).not.toBeNull();
    answers['/ai/allowance'] = ok({ capabilities: [{ ...entry, used: 1, remaining: 9 }] });
    act(() => root.unmount());
    root = createRoot(host);
    await show(<UsageView />);
    expect(host.querySelector('[data-usage-left]')).not.toBeNull();
    expect(host.querySelector('[data-usage-left] svg')).toBeNull();
    expect(host.querySelector('[data-usage-run="used"]')?.textContent).toContain('Used 1 design');
    expect(host.querySelector('[data-usage-run="returned"]')?.textContent).toContain(
      'No edit was used',
    );
  });

  it('offers a retry when it cannot load, and says when there is nothing yet', async () => {
    await show(<UsageView />);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('could not be loaded');
    answers['/ai/allowance'] = ok({ capabilities: [] });
    answers['/ai/usage'] = ok({ typical: [], runs: [] });
    await act(() => {
      host.querySelector('button')!.click();
      return Promise.resolve();
    });
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.textContent).toContain('Your designs will appear here.');
    expect(host.textContent).toContain('There is no limit on your designs right now.');
  });
});

describe('the Generate line and the progress', () => {
  const gen: GenState = { label: 'Generate', line: 'old', disabled: false, action: 'generate' };
  it('says the cost and what is left only while the switch is on and the press can run', () => {
    const left = { ...entry, remaining: 7 };
    expect(withAllowance(gen, false, left)).toBe(gen);
    expect(withAllowance(gen, true, left).line).toBe(
      'This uses 1 design. 7 of 10 designs left. More free up on 14 Jan.',
    );
    const off: GenState = { ...gen, disabled: true, action: 'none' };
    expect(withAllowance(off, true, left)).toBe(off);
  });

  const run = {
    run_id: 'r1',
    status: 'running',
    stage: 'queued',
    concept: null,
    of: null,
    concepts: [],
    use_returned: false,
  } as unknown as WorkspaceRun;
  it('shows plain stages, the usual time and a Cancel that asks once', async () => {
    const onCancel = vi.fn(() => Promise.resolve(true));
    await show(<StageIndicator run={run} progress={{ typicalSeconds: 25, onCancel }} />);
    expect(host.textContent).toContain('In line');
    expect(host.textContent).toContain('Usually about 25 seconds.');
    const cancel = host.querySelector<HTMLButtonElement>('[data-stage-cancel]')!;
    await act(() => {
      cancel.click();
      return Promise.resolve();
    });
    await act(() => {
      cancel.click();
      return Promise.resolve();
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(cancel.textContent).toBe('Stopping');
    await show(
      <StageIndicator
        run={{ ...run, stage: 'saving' }}
        progress={{ typicalSeconds: 25, onCancel }}
      />,
    );
    expect(host.querySelector('[data-stage-cancel]')).toBeNull();
  });
  it('is unchanged without the switch', async () => {
    await show(<StageIndicator run={run} />);
    expect(host.querySelector('[data-stage-cancel]')).toBeNull();
    expect(host.textContent).not.toContain('Usually');
  });
});
