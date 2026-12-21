import { describe, expect, it } from 'vitest';
import {
  ConfirmTurnRequest,
  CreateTurnRequest,
  DuplicateRedesignVersion,
  TURN_STEP_JSON_SCHEMA,
  TurnIntent,
  TurnStep,
  UpdateRedesignVersion,
  WorkspaceTurn,
  chatSuggestions,
  isTurnProposal,
} from './index';

const uuid = '11111111-1111-4111-8111-111111111111';

describe('ARD 10 turn contracts', () => {
  it('parses the worked example step', () => {
    const step = TurnStep.parse({
      reply:
        'I will change only the floor to a light oak finish and keep the bed and everything else.',
      intent: {
        kind: 'edit',
        target: { label: 'floor' },
        change: 'light oak wooden floor',
        edit_kind: 'material',
      },
      planned_changes: ['Floor: light oak finish'],
      keep: ['bed'],
    });
    expect(step.intent.kind).toBe('edit');
  });

  it('refuses unknown intent kinds, extra keys and markup', () => {
    expect(TurnIntent.safeParse({ kind: 'call_tool', tool: 'delete' }).success).toBe(false);
    expect(TurnIntent.safeParse({ kind: 'ask', question: 'Which?', extra: 1 }).success).toBe(false);
    expect(TurnIntent.safeParse({ kind: 'ask', question: '<b>Which</b>' }).success).toBe(false);
    expect(
      TurnIntent.safeParse({ kind: 'ask', question: 'Which?', options: ['a', 'b', 'c', 'd', 'e'] })
        .success,
    ).toBe(false);
  });

  it('set_controls refuses server-owned keys', () => {
    expect(
      TurnIntent.safeParse({ kind: 'set_controls', patch: { furnishing: 'minimal' } }).success,
    ).toBe(true);
    for (const patch of [
      { seed: 3 },
      { preferences: { liked_styles: [] } },
      { references: [] },
      { style_id: uuid },
      { prompt: 'x' },
    ]) {
      expect(TurnIntent.safeParse({ kind: 'set_controls', patch }).success).toBe(false);
    }
  });

  it('caps planned changes at five and keep at eight', () => {
    const base = { reply: 'ok', intent: { kind: 'explain', topic: 'limits' }, keep: [] };
    expect(TurnStep.safeParse({ ...base, planned_changes: Array(6).fill('x') }).success).toBe(
      false,
    );
    expect(
      TurnStep.safeParse({ ...base, planned_changes: [], keep: Array(9).fill('x') }).success,
    ).toBe(false);
  });

  it('the JSON schema is an object schema', () => {
    expect((TURN_STEP_JSON_SCHEMA as { type?: string }).type).toBe('object');
  });

  it('turn request takes a nullable version and a selection', () => {
    expect(
      CreateTurnRequest.safeParse({ text: 'hi', version_id: null, nonce: 'a'.repeat(16) }).success,
    ).toBe(true);
    expect(
      CreateTurnRequest.safeParse({
        text: 'paint this',
        version_id: uuid,
        nonce: 'a'.repeat(16),
        selection: { kind: 'box', x: 0.1, y: 0.1, w: 0.2, h: 0.2, mode: 'paint' },
      }).success,
    ).toBe(true);
    expect(
      CreateTurnRequest.safeParse({ text: '', version_id: null, nonce: 'a'.repeat(16) }).success,
    ).toBe(false);
  });

  it('a stored turn reads with action and keep', () => {
    expect(
      WorkspaceTurn.parse({
        id: uuid,
        role: 'assistant',
        text: 'I will change the floor.',
        intent: { kind: 'edit', target: { label: 'floor' }, change: 'oak', edit_kind: 'material' },
        planned_changes: ['Floor: oak'],
        keep: ['bed'],
        action: { kind: 'edit', run_id: uuid, edit_id: uuid },
        status: 'queued',
        run_id: null,
        created_at: '2026-11-25T10:00:00.000Z',
      }).action?.kind,
    ).toBe('edit');
  });

  it('versions: label rename and same-project branch', () => {
    expect(UpdateRedesignVersion.safeParse({ label: 'Warm evening' }).success).toBe(true);
    expect(UpdateRedesignVersion.safeParse({ label: 'x'.repeat(61) }).success).toBe(false);
    expect(UpdateRedesignVersion.safeParse({}).success).toBe(false);
    expect(UpdateRedesignVersion.safeParse({ note: 'n' }).success).toBe(true);
    expect(DuplicateRedesignVersion.safeParse({ same_project: true }).success).toBe(true);
  });

  it('chat suggestions come from the reading', () => {
    expect(chatSuggestions(null)).toEqual([{ kind: 'warmer_light' }]);
    const chips = chatSuggestions({
      furniture: [{ category: 'l-shaped-sofa' }, { category: 'coffee-table' }],
    } as never);
    expect(chips.map((c) => c.label ?? c.kind)).toEqual([
      'L shaped sofa',
      'coffee table',
      'floor',
      'warmer_light',
    ]);
  });
});

describe('AI-08 confirm before spend', () => {
  const base = { text: 'warmer', version_id: null, nonce: 'a'.repeat(16) };
  const turn = {
    id: uuid,
    role: 'assistant',
    text: 'Here is what Tatva AI plans.',
    intent: { kind: 'generate', direction: 'warmer' },
    planned_changes: ['Warmer colours'],
    action: { kind: 'none' },
    status: 'planned',
    run_id: null,
    created_at: '2026-12-21T10:00:00.000Z',
  } as const;

  it('hold_spend is optional and only ever true', () => {
    expect(CreateTurnRequest.safeParse(base).success).toBe(true);
    expect(CreateTurnRequest.safeParse({ ...base, hold_spend: true }).success).toBe(true);
    expect(CreateTurnRequest.safeParse({ ...base, hold_spend: false }).success).toBe(false);
  });

  it('a confirm carries a nonce of 16 to 64 characters and nothing else', () => {
    expect(ConfirmTurnRequest.safeParse({ nonce: 'b'.repeat(16) }).success).toBe(true);
    expect(ConfirmTurnRequest.safeParse({ nonce: 'short' }).success).toBe(false);
    expect(ConfirmTurnRequest.safeParse({ nonce: 'b'.repeat(16), extra: 1 }).success).toBe(false);
  });

  it('a proposal is a planned generate or edit step with nothing queued and no failure', () => {
    expect(WorkspaceTurn.parse(turn)).toBeTruthy();
    expect(isTurnProposal(turn)).toBe(true);
    expect(isTurnProposal({ ...turn, status: 'queued' })).toBe(false);
    expect(isTurnProposal({ ...turn, intent: { kind: 'ask', question: 'Which wall?' } })).toBe(
      false,
    );
    expect(isTurnProposal({ ...turn, action: { kind: 'segments' } })).toBe(false);
    expect(isTurnProposal({ ...turn, role: 'member' })).toBe(false);
  });
});
