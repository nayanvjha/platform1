import { FROM_BOARDS_MAX, HomeProjectFromBoards } from '@tatva/contracts';
import { describe, expect, it, vi } from 'vitest';
import type { UserActor } from '../../common/access/current-user.decorator';
import type { Target } from '../projects/project-assets.service';
import { FromBoardsService } from './from-boards.service';

const ME = '00000000-0000-4000-8000-000000000001';
const B1 = '00000000-0000-4000-8000-0000000000b1';
const B2 = '00000000-0000-4000-8000-0000000000b2';
const B3 = '00000000-0000-4000-8000-0000000000b3';
const PROJECT = '00000000-0000-4000-8000-0000000000a1';
const KEY = '00000000-0000-4000-8000-0000000000c1';
const actor = { userId: ME } as UserActor;

const board = (id: string) => ({ id, name: `Board ${id.slice(-2)}`, made_with_ai: false });

/**
 * A database whose first read is the board ownership check; later reads (the project head) answer
 * `head`. The idempotency service runs `create` (no replay here; replay is covered in the e2e).
 */
function setup(opts: {
  on?: { spine: boolean; journey: boolean };
  boards: ReturnType<typeof board>[];
  head?: { archived: boolean; role: string };
  present?: Set<string>;
}) {
  const on = opts.on ?? { spine: true, journey: true };
  const execute = vi.fn();
  execute.mockResolvedValueOnce(opts.boards);
  if (opts.head)
    execute.mockResolvedValue([{ id: PROJECT, name: 'Home', owner_user_id: ME, ...opts.head }]);
  const tx = { execute };
  const db = { transaction: (fn: (t: unknown) => unknown) => fn(tx) };
  const isOn = vi.fn((id: string) =>
    Promise.resolve(id === 'project_spine' ? on.spine : on.journey),
  );
  const idempotency = {
    run: vi.fn(async (_tx, _req, create: () => Promise<{ status: number; body: unknown }>) => {
      const c = await create();
      return { status: c.status, body: c.body, replayed: false };
    }),
  };
  const insertProject = vi.fn().mockResolvedValue(PROJECT);
  const insertAsset = vi.fn((_tx: unknown, _a: unknown, _p: string, t: Target) =>
    Promise.resolve({
      id: `asset-${t.value}`,
      already_present: opts.present?.has(t.value) ?? false,
    }),
  );
  const svc = new FromBoardsService(
    { db } as never,
    { isOn } as never,
    idempotency as never,
    { insertProject } as never,
    { insertAsset } as never,
  );
  return { svc, execute, insertProject, insertAsset, idempotency };
}

describe('make a project from saved boards (UX-06)', () => {
  it('creates "My home" and links each board once, copying nothing', async () => {
    const s = setup({ boards: [board(B1), board(B2), board(B3)] });
    const r = await s.svc.run(actor, { board_ids: [B1, B2, B3] }, KEY);
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ project_id: PROJECT, linked: 3, skipped: 0 });
    expect(s.insertProject).toHaveBeenCalledWith(expect.anything(), ME, { name: 'My home' });
    expect(s.insertAsset).toHaveBeenCalledTimes(3);
    const targets = s.insertAsset.mock.calls.map((c) => c[3]);
    expect(targets.map((t) => [t.kind, t.source, t.value])).toEqual([
      ['board', 'board', B1],
      ['board', 'board', B2],
      ['board', 'board', B3],
    ]);
    // Only reads and the link rows: no board or item is copied or moved.
    for (const call of s.execute.mock.calls) {
      const text = JSON.stringify(call[0]);
      expect(text).not.toMatch(/INSERT INTO board|UPDATE boards|UPDATE board_items/);
    }
  });

  it('adds to an existing project; a board already there is skipped, not linked twice', async () => {
    const s = setup({
      boards: [board(B1), board(B2)],
      head: { archived: false, role: 'owner' },
      present: new Set([B1]),
    });
    const r = await s.svc.run(actor, { board_ids: [B1, B2], project_id: PROJECT }, KEY);
    expect(r.body).toEqual({ project_id: PROJECT, linked: 1, skipped: 1 });
    expect(r.status).toBe(201);
    expect(s.insertProject).not.toHaveBeenCalled();
  });

  it('answers 200 with "Already in this project" counts when every board is there', async () => {
    const s = setup({
      boards: [board(B1)],
      head: { archived: false, role: 'editor' },
      present: new Set([B1]),
    });
    const r = await s.svc.run(actor, { board_ids: [B1], project_id: PROJECT }, KEY);
    expect(r).toMatchObject({ status: 200, body: { linked: 0, skipped: 1 } });
  });

  it("refuses a board that is not the caller's own, before anything is written", async () => {
    const s = setup({ boards: [board(B1)] }); // B2 is someone else's or gone
    await expect(s.svc.run(actor, { board_ids: [B1, B2] }, KEY)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(s.idempotency.run).not.toHaveBeenCalled();
    expect(s.insertProject).not.toHaveBeenCalled();
    expect(s.insertAsset).not.toHaveBeenCalled();
  });

  it('refuses an archived project', async () => {
    const s = setup({ boards: [board(B1)], head: { archived: true, role: 'owner' } });
    await expect(
      s.svc.run(actor, { board_ids: [B1], project_id: PROJECT }, KEY),
    ).rejects.toMatchObject({ code: 'PROJECT_ARCHIVED' });
    expect(s.insertAsset).not.toHaveBeenCalled();
  });

  it('reads nothing while smc_journey or the project spine is off', async () => {
    for (const on of [
      { spine: true, journey: false },
      { spine: false, journey: true },
    ]) {
      const s = setup({ on, boards: [board(B1)] });
      await expect(s.svc.run(actor, { board_ids: [B1] }, KEY)).rejects.toMatchObject({
        code: 'FEATURE_OFF',
      });
      expect(s.execute).not.toHaveBeenCalled();
    }
  });

  it('takes 1 to 20 distinct boards and a name up to 80 characters', () => {
    const ids = (n: number) =>
      Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    expect(HomeProjectFromBoards.safeParse({ board_ids: ids(FROM_BOARDS_MAX) }).success).toBe(true);
    expect(HomeProjectFromBoards.safeParse({ board_ids: ids(21) }).success).toBe(false);
    expect(HomeProjectFromBoards.safeParse({ board_ids: [] }).success).toBe(false);
    expect(HomeProjectFromBoards.safeParse({ board_ids: [B1, B1] }).success).toBe(false);
    expect(HomeProjectFromBoards.safeParse({ board_ids: [B1], name: 'x'.repeat(81) }).success).toBe(
      false,
    );
  });
});
