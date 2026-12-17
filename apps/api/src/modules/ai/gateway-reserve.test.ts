import { ROOM_VISUAL_KIND, ROOM_VISUAL_MAX_PAID_CALLS } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import type { Env } from '../../config/env';
import { AiGatewayService } from './gateway.service';

/**
 * ARD 03C gateway changes: the nonce joins the input hash (debt 4) and the envelope reservation
 * refuses a run whose estimate would pass the monthly cap (debt 5). Stubs only; the database
 * behaviour is in `test/workspace.e2e.test.ts` and the worker's release in `ard-use-return`.
 */

const SETTINGS: Record<string, unknown> = {
  'ai.routes': { room_redesign: { primary: 'fake', model_id: 'fake-image-1', region: 'local' } },
  'ai.providers': { fake: { enabled: true } },
};

function gateway(opts: {
  envelope?: number;
  spent: number;
  inFlight: number;
  estimate: number | ((op: string, req: { concepts?: number }) => number);
  registry?: boolean;
}) {
  const db = {
    sql: () => Promise.resolve([{ s: String(opts.spent), r: String(opts.inFlight) }]),
  };
  const settings = {
    get: (key: string) => Promise.resolve(SETTINGS[key]),
    getOptional: (key: string) =>
      Promise.resolve(key === 'ai.envelope_paise_month' ? opts.envelope : SETTINGS[key]),
  };
  const registry = {
    resolve: () => ({
      primary: {
        estimate: (op: string, req: { concepts?: number }) => ({
          paise: typeof opts.estimate === 'number' ? opts.estimate : opts.estimate(op, req),
          basis: 'test',
        }),
      },
      modelId: 'fake-image-1',
      region: 'local',
    }),
  };
  return new AiGatewayService(
    db as never,
    {} as never,
    settings as never,
    {} as never,
    { APP_ENV: 'test' } as Env,
    opts.registry === false ? undefined : (registry as never),
  );
}

const run = (capability: 'room_redesign' | 'room_analysis' = 'room_redesign') => ({
  capability,
  inputFileIds: ['f1', 'f2'],
  params: { concepts: 3, instruction: 'Edit this photograph' },
});

describe('input hash with a nonce (debt 4)', () => {
  it('the same settings and nonce give the same hash; a new nonce gives a new one', () => {
    const params = { concepts: 2, instruction: 'x', project_id: 'p' };
    const a = AiGatewayService.inputHash(['s1'], { ...params, nonce: 'n'.repeat(64) }, '');
    const b = AiGatewayService.inputHash(['s1'], { ...params, nonce: 'n'.repeat(64) }, '');
    const c = AiGatewayService.inputHash(['s1'], { ...params, nonce: 'm'.repeat(36) }, '');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(AiGatewayService.inputHash(['s1'], params, '')).not.toBe(a);
  });
});

describe('envelope reservation (debt 5)', () => {
  it('refuses with AI_DISABLED paused when spend, reservations and the estimate pass the cap', async () => {
    await expect(
      gateway({ envelope: 1600, spent: 1000, inFlight: 200, estimate: 500 }).reserve(run()),
    ).rejects.toMatchObject({ code: 'AI_DISABLED', details: { reason: 'paused' } });
  });

  it('reserves the estimate when it fits, and exactly at the cap', async () => {
    expect(
      await gateway({ envelope: 1800, spent: 1000, inFlight: 200, estimate: 500 }).reserve(run()),
    ).toBe(500);
    expect(
      await gateway({ envelope: 1700, spent: 1000, inFlight: 200, estimate: 500 }).reserve(run()),
    ).toBe(500);
    expect(await gateway({ spent: 9e9, inFlight: 0, estimate: 500 }).reserve(run())).toBe(500);
  });

  it('A19 (register 6) text capabilities reserve their estimate, and are refused past the cap', async () => {
    expect(
      await gateway({ envelope: 1800, spent: 1000, inFlight: 200, estimate: 500 }).reserve(
        run('room_analysis'),
      ),
    ).toBe(500);
    await expect(
      gateway({ envelope: 1600, spent: 1000, inFlight: 200, estimate: 500 }).reserve(
        run('room_analysis'),
      ),
    ).rejects.toMatchObject({ code: 'AI_DISABLED', details: { reason: 'paused' } });
  });

  it('holds a plan picture and room to real at the picture price, not the text price of 0', async () => {
    // As the real picture adapters answer: only a picture has a price.
    const estimate = (op: string, req: { concepts?: number }) =>
      op === 'editImage' ? 100 * (req.concepts ?? 1) : 0;
    const held = (params: Record<string, unknown>) =>
      gateway({ spent: 0, inFlight: 0, estimate }).reserve({
        capability: 'plan_render',
        inputFileIds: [],
        params,
      });
    expect(await held({ kind: 'plan_picture', concepts: 1 })).toBe(100);
    // One request for a real room may be charged for several calls (a correction, a hang).
    expect(await held({ kind: ROOM_VISUAL_KIND, concepts: 1 })).toBe(
      100 * ROOM_VISUAL_MAX_PAID_CALLS,
    );
  });

  it('reserves nothing for segmentation or without a registry', async () => {
    expect(
      await gateway({ envelope: 0, spent: 10, inFlight: 0, estimate: 500 }).reserve({
        ...run(),
        capability: 'room_segment',
      }),
    ).toBe(0);
    expect(
      await gateway({
        envelope: 0,
        spent: 10,
        inFlight: 0,
        estimate: 500,
        registry: false,
      }).reserve(run()),
    ).toBe(0);
  });

  it('A19 (register 6) reads the spend on the connection it is given (the insert transaction under the lock)', async () => {
    const g = gateway({ envelope: 1800, spent: 9e9, inFlight: 0, estimate: 500 });
    const calls: string[] = [];
    const tx = (strings: TemplateStringsArray) => {
      calls.push(strings.join('?'));
      return Promise.resolve([{ s: '1000', r: '200', e: null }]);
    };
    expect(await g.reserve(run('room_analysis'), new Date(), tx as never)).toBe(500);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('reserved_paise');
  });

  it('counts reservations in flight in the month spend', async () => {
    expect(await gateway({ spent: 1000, inFlight: 250, estimate: 0 }).monthSpend()).toBe(1250);
  });
});
