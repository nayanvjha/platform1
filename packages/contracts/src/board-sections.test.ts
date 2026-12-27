import { describe, expect, it } from 'vitest';
import {
  BOARD_SECTIONS_KEPT_MAX,
  BOARD_SECTIONS_MAX,
  BoardItemsMove,
  BoardProfessionals,
  BoardSearchBody,
  BoardSectionPatch,
} from './board-sections';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

describe('board sections contracts (SMC-01)', () => {
  it('a move names each item once and never goes before itself', () => {
    expect(BoardItemsMove.safeParse({ item_ids: [A], section_id: null }).success).toBe(true);
    expect(BoardItemsMove.safeParse({ item_ids: [A, A], section_id: B }).success).toBe(false);
    expect(
      BoardItemsMove.safeParse({ item_ids: [A], section_id: B, before_item_id: A }).success,
    ).toBe(false);
    expect(BoardItemsMove.safeParse({ item_ids: [], section_id: B }).success).toBe(false);
  });
  it('a change to a section changes something', () => {
    expect(BoardSectionPatch.safeParse({}).success).toBe(false);
    expect(BoardSectionPatch.safeParse({ position: 0 }).success).toBe(true);
  });
  it('a new board takes 12 sections, and a search still takes every section an older board kept', () => {
    expect([BOARD_SECTIONS_MAX, BOARD_SECTIONS_KEPT_MAX]).toEqual([12, 40]);
    const ids = (n: number) => Array.from({ length: n }, () => A);
    expect(BoardSearchBody.safeParse({ section_ids: ids(41) }).success).toBe(true);
    expect(BoardSearchBody.safeParse({ section_ids: ids(42) }).success).toBe(false);
  });
  it('a professional is never shown without a reason', () => {
    const r = BoardProfessionals.shape.data.element.shape.reasons;
    expect(r.safeParse({ styles: [], rooms: [] }).success).toBe(false);
    expect(r.safeParse({ styles: ['Japandi'], rooms: [] }).success).toBe(true);
  });
});
