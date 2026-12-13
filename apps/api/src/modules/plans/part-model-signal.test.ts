import type { PartProposalResult } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import {
  partModelFailureClass,
  partModelSignal,
  type PartModelSignalInput,
} from './part-model-signal';

const RUN = '0b6c2f0e-4f5e-4a0b-9d1e-7a0f2c3b4d5e';
const question = (reason: string): PartProposalResult =>
  ({
    kind: 'question',
    run_id: RUN,
    reason,
    question: 'How tall should Meera want the wardrobe?',
    rule: null,
  }) as PartProposalResult;

const base: PartModelSignalInput = {
  result: question('checks_failed'),
  firstCallFailed: false,
  repairs: 2,
  stop: 'cap',
  geometryFindings: 0,
  modelId: 'claude-sonnet-5-5',
};

describe('AHS-P11.3 part_model signal', () => {
  it('tags capability, class, repair count, model id and stop; never the question text', () => {
    const s = partModelSignal(base)!;
    expect(s.message).toBe('part_model turn failed: prompt');
    expect(s.tags).toEqual({
      capability: 'part_model',
      failure_class: 'prompt',
      repair_count: '2',
      model_id: 'claude-sonnet-5-5',
      stop: 'cap',
      reason: 'checks_failed',
      error_code: 'none',
    });
    expect(JSON.stringify(s)).not.toContain('Meera');
  });

  it('maps each R/20 failure class', () => {
    expect(partModelFailureClass({ ...base, geometryFindings: 1 })).toBe('geometry');
    expect(partModelFailureClass({ ...base, firstCallFailed: true, result: null })).toBe('model');
    expect(
      partModelFailureClass({
        ...base,
        firstCallFailed: true,
        refusal: 'blocked_policy',
        result: null,
      }),
    ).toBe('prompt');
    expect(
      partModelSignal({
        ...base,
        firstCallFailed: true,
        refusal: 'unavailable',
        errorCode: 'TIMED_OUT',
        result: null,
      })!.tags,
    ).toMatchObject({ failure_class: 'model', error_code: 'TIMED_OUT' });
    expect(partModelFailureClass({ ...base, result: question('unavailable') })).toBe('model');
    expect(partModelFailureClass({ ...base, result: question('validation_failed') })).toBe(
      'prompt',
    );
    expect(partModelFailureClass({ ...base, result: question('unknown_object') })).toBe(
      'retrieval',
    );
    expect(partModelFailureClass({ ...base, result: question('object_mismatch') })).toBe(
      'retrieval',
    );
  });

  it('sends nothing for a normal question, a route, a clean proposal or an operational stop', () => {
    for (const reason of ['ask_user', 'missing', 'has_spec', 'no_spec', 'locked', 'nothing'])
      expect(partModelSignal({ ...base, stop: null, result: question(reason) })).toBeNull();
    expect(
      partModelSignal({
        ...base,
        stop: null,
        result: { kind: 'route', run_id: RUN, route: 'placement', text: 'Move it' },
      }),
    ).toBeNull();
    expect(partModelSignal({ ...base, stop: null, result: null })).toBeNull();
    for (const stop of ['kill_switch', 'paused', 'budget'])
      expect(partModelSignal({ ...base, stop, geometryFindings: 3 })).toBeNull();
  });

  it('clamps the repair count and refuses an odd model id', () => {
    const s = partModelSignal({ ...base, repairs: 7, modelId: 'model with spaces' })!;
    expect(s.tags.repair_count).toBe('2');
    expect(s.tags.model_id).toBe('unknown');
    expect(partModelSignal({ ...base, modelId: null })!.tags.model_id).toBe('unknown');
  });
});
