// @vitest-environment jsdom
import { AdminGeometryHealth } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GeometryHealthPanel } from './GeometryHealthPanel';

/** AHS-P11.3: the AHS health panel on the Queues page renders counts only. */
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const data = AdminGeometryHealth.parse({
  windows: [
    {
      window: '1h',
      queued: 1,
      running: 0,
      done: 2,
      failed: 1,
      cancelled: 0,
      timed_out: 1,
      failure_rate: 0.3333,
      p95_wall_ms: 1000,
      p95_queue_wait_ms: 2000,
    },
    {
      window: '24h',
      queued: 1,
      running: 0,
      done: 2,
      failed: 2,
      cancelled: 0,
      timed_out: 1,
      failure_rate: 0.5,
      p95_wall_ms: null,
      p95_queue_wait_ms: 12_000,
    },
  ],
  error_codes_24h: [{ error_code: 'TIMED_OUT', n: 1 }],
  executors_24h: [{ executor_id: 'manifold', executor_version: 'manifold-3d@4.0.0', runs: 4 }],
  part_model_month: { runs: 2, failed: 1, repair_events: 1 },
  envelope: {
    envelope_paise: 1_500_000,
    spent_paise: 1_200_000,
    reserved_paise: 0,
    used_ratio: 0.8,
  },
  checked_at: '2026-12-13T00:00:00.000Z',
});

describe('GeometryHealthPanel (AHS-P11.3)', () => {
  it('shows both windows, the errors, the engine, part proposals and the envelope share', () => {
    act(() => root.render(<GeometryHealthPanel data={data} />));
    const text = host.textContent ?? '';
    const rows = [...host.querySelectorAll('tbody tr')].map((r) => r.textContent);
    expect(rows[0]).toBe('Last hour1021133.3%1000 ms2000 ms');
    expect(rows[1]).toBe('Last day1022150%None yet12 s');
    expect(text).toContain('Errors in the last day: TIMED_OUT 1.');
    expect(text).toContain('manifold manifold-3d@4.0.0 (4)');
    expect(text).toContain(
      'Tatva AI part proposals this month: 2 runs, 1 failed, 1 automatic repairs.',
    );
    expect(text).toContain('Rs 12,000 of Rs 15,000 (80%)');
    expect(text).not.toMatch(/\bAI\b(?<!Tatva AI)/);
  });

  it('says when no limit is set and when nothing failed', () => {
    act(() =>
      root.render(
        <GeometryHealthPanel
          data={{
            ...data,
            error_codes_24h: [],
            executors_24h: [],
            envelope: { envelope_paise: null, spent_paise: 0, reserved_paise: 0, used_ratio: null },
          }}
        />,
      ),
    );
    const text = host.textContent ?? '';
    expect(text).toContain('No geometry errors in the last day.');
    expect(text).toContain('No monthly limit is set.');
  });
});
