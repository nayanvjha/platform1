import type { PlanScene } from '@tatva/contracts';
import type { Sql } from 'postgres';
import { expect, it, vi } from 'vitest';
import { exportGeometryHash } from '../src/exports/geometry-hash';

const switchOn = vi.hoisted(() => vi.fn());
vi.mock('../src/switch-on', () => ({ switchOn }));

const sql = {} as Sql;
const unreadable = { floors: null } as unknown as PlanScene;

it('a plan whose hash cannot be worked out is still drawn, without one', async () => {
  switchOn.mockResolvedValue(true);
  await expect(exportGeometryHash(sql, unreadable)).resolves.toEqual({});
});

it('does not work a hash out while the switch is off', async () => {
  switchOn.mockResolvedValue(false);
  await expect(exportGeometryHash(sql, unreadable)).resolves.toEqual({});
});
