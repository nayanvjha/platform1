import {
  AiProviderError,
  type AiModelsSetting,
  type AiProvider,
  type StructuredRequest,
} from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { metered, paidBy, type CreditCall, type CreditFigures } from './credit';
import { FakeAdapter } from './fake';
import { rankModels, testedRoutes } from './model-choice';

const ask: StructuredRequest = {
  capability: 'room_talk',
  model_id: 'm',
  prompt_version: 'v1',
  system: 's',
  user_text: 'u',
  images: [],
  schema: {},
  max_output_tokens: 100,
};

function desk(answer: { id: string } | { refused: 'credit_spent' } | null) {
  const held: CreditCall[] = [];
  const settled: CreditFigures[] = [];
  return {
    held,
    settled,
    hold: (c: CreditCall) => (held.push(c), Promise.resolve(answer)),
    settle: (_: string, __: string, f: CreditFigures) => (settled.push(f), Promise.resolve()),
  };
}
function model(answer: object | Error) {
  let calls = 0;
  const a: AiProvider = Object.assign(new FakeAdapter(), {
    estimate: () => ({ paise: 90.2, basis: 'told' }),
    generateText: () => {
      calls += 1;
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
  });
  return { a, calls: () => calls };
}
const usage = { tokens_in: 10, tokens_out: 5, images_out: 0 };

describe('the credit of an account', () => {
  it('holds the most a call can cost, then writes what it did cost', async () => {
    const d = desk({ id: 'one' });
    const m = metered(model({ billed_paise: 40, usage }).a, d);
    await paidBy({ userId: 'u1', project: 'p1' }, () => m.generateText(ask));
    expect(d.held).toMatchObject([
      { account: 'fake', most_paise: 91, model_id: 'm', payer: { userId: 'u1', project: 'p1' } },
    ]);
    expect(d.settled).toEqual([{ cost_paise: 40, tokens_in: 10, tokens_out: 5, pictures: 0 }]);
  });

  it('counts an answer without a price at its most', async () => {
    const d = desk({ id: 'one' });
    await metered(model({ usage }).a, d).generateText(ask);
    expect(d.settled[0]!.cost_paise).toBe(91);
    expect(d.held[0]!.payer).toBeUndefined();
  });

  it('sends nothing when the desk refuses', async () => {
    const m = model({ usage });
    await expect(
      metered(m.a, desk({ refused: 'credit_spent' })).generateText(ask),
    ).rejects.toMatchObject({ kind: 'refused', reason: 'credit_spent' });
    expect(m.calls()).toBe(0);
  });

  it('gives the hold back only when the provider surely billed nothing', async () => {
    for (const [kind, cost] of [
      ['refused', [0]],
      ['rate_limited', [0]],
      ['bad_request', [0]],
      ['timeout', []],
      ['unavailable', []],
      ['malformed', []],
      ['policy', []],
    ] as const) {
      const d = desk({ id: 'one' });
      const m = metered(model(new AiProviderError(kind, 'told')).a, d);
      await expect(m.generateText(ask)).rejects.toMatchObject({ kind });
      expect(d.settled.map((f) => f.cost_paise)).toEqual(cost);
    }
  });

  it('counts an answer that could not be used at its most', async () => {
    const d = desk({ id: 'one' });
    const m = metered(model(new AiProviderError('policy', 'told')).a, d);
    await expect(m.generateText(ask)).rejects.toMatchObject({ kind: 'policy' });
    // Never settled, so what was held stays counted.
    expect(d.settled).toEqual([]);
  });

  it('leaves an account without a credit as it was', async () => {
    const d = desk(null);
    const m = model({ usage });
    await metered(m.a, d).generateText(ask);
    expect(m.calls()).toBe(1);
    expect(d.settled).toEqual([]);
  });
});

describe('the choice of a model', () => {
  const r = (model_id: string, passed: number, cost_paise: number, over: object = {}) => ({
    task: 'talk',
    provider: 'p',
    model_id,
    region: 'g',
    tried: 100,
    passed,
    cost_paise,
    on: '2026-12-27',
    set: 'one',
    ...over, // prettier-ignore
  });
  const order = (results: AiModelsSetting['results']) =>
    rankModels('talk', {
      marks: { talk: { set: 'one', tried: 50, share: 0.8 } },
      results,
    }).map((m) => m.model_id);

  it('takes the cheapest that passed first, then only better ones', () => {
    expect(
      order([r('best', 99, 500), r('cheap', 85, 10), r('worse', 82, 100), r('fail', 70, 1)]),
    ).toEqual(['cheap', 'best']);
  });
  it('counts the cost of a right answer, not of a call', () => {
    expect(order([r('b', 100, 11), r('a', 80, 10)])).toEqual(['b']);
  });
  it('goes by the newest result, of the named set, with enough cases', () => {
    expect(order([r('a', 99, 10), r('a', 60, 10, { on: '2026-12-28' })])).toEqual([]);
    expect(order([r('a', 99, 10, { set: 'old' }), r('b', 20, 10, { tried: 20 })])).toEqual([]);
  });
  it('puts the tested model before the set route, and leaves other tasks alone', () => {
    const set = {
      plan_render: { primary: 'old', model_id: 'o', region: 'g', fallback: 'p', fallback_model_id: 'x' }, // prettier-ignore
      room_edit: { primary: 'old', model_id: 'o', region: 'g' },
    };
    const models = {
      marks: { plan_render: { set: 'one', tried: 50, share: 0.8 } },
      results: [r('new', 90, 5, { task: 'plan_render' })],
    };
    expect(testedRoutes(set, models)).toEqual({
      plan_render: { primary: 'p', model_id: 'new', region: 'g', fallback: 'old', fallback_model_id: 'o' }, // prettier-ignore
      room_edit: set.room_edit,
    });
    expect(testedRoutes(set, { ...models, results: [] })).toEqual(set);
  });
  it('says nothing without a mark or a result', () => {
    expect(rankModels('talk', undefined)).toEqual([]);
    expect(rankModels('talk', { marks: {}, results: [r('a', 100, 1)] })).toEqual([]);
  });
});
