import { Logger } from '@nestjs/common';
import { applyPlanCommand, createBlankPlan } from '@tatva/design';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../common/errors/api-error';
import { PlanGateService } from './plan-gate.service';

/**
 * PS-05 (FR-3 to FR-6, PS-Q4): the server gate recomputes the findings from the stored scene. A
 * version with an error is refused with 409 PLAN_APPROVAL_NOT_READY (reason, rule ids, member
 * words) and one audit row of rule ids; a clean version passes; switched off, nothing is checked.
 */
const room = applyPlanCommand(createBlankPlan('TEST gate'), {
  type: 'add_rect_room',
  x_mm: 0,
  y_mm: 0,
  w_mm: 4000,
  h_mm: 3000,
  name: 'Bedroom',
  room_type: 'bedroom',
});
// One wall removed: the room is no longer closed (PL-GEO-01, an error).
const open = applyPlanCommand(room, { type: 'remove_wall', id: room.walls[0]!.id });

function make(on: boolean, scene: unknown, storedErrors = 0) {
  const audit = {
    write: vi.fn(() => Promise.resolve()),
    writeSql: vi.fn(() => Promise.resolve()),
  };
  const handle = { db: { transaction: (fn: (t: unknown) => unknown) => fn({}) } };
  const flags = { isOn: vi.fn(() => Promise.resolve(on)) };
  const tx = { execute: vi.fn(() => Promise.resolve([{ scene, errors: storedErrors }])) };
  const svc = new PlanGateService(handle as never, flags as never, audit);
  const run = () => svc.assertPlanMayAdvance(tx as never, 'u1', 'p1', 3, 'construction_issue');
  return { audit, tx, run };
}

describe('PlanGateService (PS-05)', () => {
  it('switch off: nothing is read and every transition passes', async () => {
    const { run, tx } = make(false, open);
    await expect(run()).resolves.toBeUndefined();
    expect(tx.execute).not.toHaveBeenCalled();
  });

  it('a version with an error is refused, recomputed even when the stored count says 0', async () => {
    const { run, audit } = make(true, open, 0);
    const err = await run().then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ApiError);
    const e = err as ApiError;
    expect(e.status).toBe(409);
    expect(e.code).toBe('PLAN_APPROVAL_NOT_READY');
    expect(e.details).toMatchObject({
      reason: 'plan_has_errors',
      transition: 'construction_issue',
      version: 3,
    });
    expect(e.details.rule_ids).toContain('PL-GEO-01');
    expect(e.message).toMatch(
      /^This plan has an error to fix first: .+ Fix it in Checks, save, then try again\.$/,
    );
    expect(audit.write).toHaveBeenCalledTimes(1);
    const entry = (audit.write.mock.calls[0] as unknown[])[1] as { action: string; after: object };
    expect(entry.action).toBe('plan.transition_refused');
    expect(JSON.stringify(entry.after)).not.toContain('walls');
  });

  it('logs a stored count that no longer matches, ids and counts only (AC-3)', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    try {
      await make(true, room, 2).run();
      expect(log).toHaveBeenCalledTimes(1);
      expect(JSON.parse(log.mock.calls[0]![0] as string)).toEqual({
        event: 'plan_gate_stale_findings',
        plan_id: 'p1',
        version: 3,
        stored_errors: 2,
        recomputed_errors: 0,
      });
      log.mockClear();
      await make(true, room, 0).run();
      expect(log).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it('a clean version passes and writes nothing', async () => {
    const { run, audit } = make(true, room);
    await expect(run()).resolves.toBeUndefined();
    expect(audit.write).not.toHaveBeenCalled();
  });
});
