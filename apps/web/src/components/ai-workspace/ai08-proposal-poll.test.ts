import type { WorkspaceTurn } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { turnsActive } from './workspace-model';

// AI-08: a proposal made on the phone (status planned, nothing queued) waits for Make it. The web
// poller follows turns whose step runs; it must not poll for ever on a proposal. TEST FIXTURES.

const turn = (over: Partial<WorkspaceTurn>): WorkspaceTurn => ({
  id: '00000000-0000-4000-8000-000000000301',
  role: 'assistant',
  text: 'Here is what Tatva AI plans.',
  intent: { kind: 'generate', direction: 'warmer' },
  planned_changes: ['Warmer colours'],
  action: { kind: 'none' },
  status: 'planned',
  run_id: null,
  created_at: '2026-12-21T10:00:00.000Z',
  ...over,
});

describe('AI-08 proposals and the web poller', () => {
  it('a proposal keeps nothing polling', () => {
    expect(turnsActive({ turns: [turn({})] })).toBe(false);
  });

  it('a confirmed proposal (queued) and a segments search (planned) still poll', () => {
    expect(
      turnsActive({
        turns: [turn({ status: 'queued', action: { kind: 'generation' } })],
      }),
    ).toBe(true);
    expect(
      turnsActive({
        turns: [
          turn({
            intent: { kind: 'ask', question: 'Finding that part first.' },
            action: { kind: 'segments' },
          }),
        ],
      }),
    ).toBe(true);
  });
});
