import { PAGE, PAGE_MARGIN, scene } from '@tatva/core';
import { describe, expect, it } from 'vitest';
import { gridPlacements } from './board-convert.service';

/**
 * MB-01: a board that was never arranged on its page becomes a moodboard with its items in a tidy
 * grid inside the portrait page. The database paths (idempotency, ownership, the board unchanged)
 * are in `apps/api/test/moodboard-entry.e2e.test.ts`.
 */
describe('gridPlacements', () => {
  const ids = Array.from({ length: 7 }, (_, i) => `item-${i}`);

  it('places every item in three columns inside the page margins', () => {
    const grid = gridPlacements(ids);
    expect(grid).toHaveLength(7);
    expect(new Set(grid.map((p) => p.x)).size).toBe(3);
    for (const p of grid) {
      expect(p.x).toBeGreaterThanOrEqual(PAGE_MARGIN);
      expect(p.x + p.w).toBeLessThanOrEqual(PAGE.portrait.w - PAGE_MARGIN + 0.001);
      expect(p.w).toBe(p.h);
    }
    expect(grid.map((p) => p.item_id)).toEqual(ids);
  });

  it('keeps no more than a page may hold', () => {
    expect(gridPlacements(Array.from({ length: 80 }, (_, i) => `i${i}`))).toHaveLength(60);
  });

  it('maps through the same board conversion as the batch job', () => {
    const items = new Map(ids.map((id) => [id, { kind: 'image' as const, file_id: `file-${id}` }]));
    let n = 0;
    const { elements, skipped } = scene.boardToElements(
      PAGE.portrait,
      gridPlacements(ids),
      items,
      () => `e${n++}`,
    );
    expect(skipped).toEqual([]);
    expect(elements[0]!.type).toBe('frame');
    expect(elements).toHaveLength(8);
  });
});
