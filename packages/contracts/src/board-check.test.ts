import { describe, expect, it } from 'vitest';
import {
  BoardCheckArea,
  BoardCheckEssentialsSetting,
  BoardCheckResult,
  BoardFinding,
  BoardFindingKind,
  BOARD_CHECK_WORDS,
  boardCheckedLine,
  boardFindingText,
  boardGroups,
  boardGroupTitle,
  boardNotCountedLine,
} from './board-check';

const id = '3f2b8c1e-5d4a-4f6b-9c7d-1a2b3c4d5e6f';
const FACTS: Record<BoardFindingKind, Record<string, string | number>> = {
  off_palette: { item_colour: 'Deep blue', nearest_colour: 'Light orange', delta_e: 40 },
  duplicate_image: { match: 'same_file', copies: 2 },
  missing_essential: { slot: 'rug', label: 'Rug' },
  cannot_check_essential: { slot: 'lighting', label: 'Lighting' },
  no_credit: { reason: 'credit' },
  tatva_ai_unlabelled: {},
  declared_ai_unlabelled: {},
  product_unavailable: { reason: 'not_listed' },
};
const text = (kind: BoardFindingKind, over: Record<string, string | number> = {}) =>
  boardFindingText({ kind, facts: { ...FACTS[kind], ...over } });

describe('board check words', () => {
  it('names each finding from its facts', () => {
    expect(text('off_palette')).toBe('Deep blue. The nearest board colour is light orange.');
    expect(text('duplicate_image')).toBe('The same picture appears twice');
    expect(text('duplicate_image', { copies: 3 })).toBe('The same picture appears 3 times');
    expect(text('duplicate_image', { match: 'near' })).toBe('2 pictures are near duplicates');
    expect(text('missing_essential')).toBe('No rug yet');
    expect(text('cannot_check_essential')).toBe("Lighting can't be checked yet");
    expect(text('no_credit', { reason: 'rights' })).toBe('This picture has no licence record');
    expect(text('product_unavailable', { reason: 'picture' })).toMatch(/withdrew/);
  });

  it('AC-V3-3: the empty state names only the rules that ran', () => {
    expect(boardCheckedLine(['duplicates', 'credits'])).toBe('Checked duplicates and credits.');
    expect(boardCheckedLine(['catalogue'])).toBe('Checked catalogue.');
    expect(boardCheckedLine([])).toBe('');
    expect(boardCheckedLine(BoardCheckArea.options)).not.toMatch(/overlap|align|spacing/i);
    expect(boardNotCountedLine(0)).toBeNull();
    expect(boardNotCountedLine(1)).toMatch(/^1 item has/);
  });

  it('groups findings by kind, in one order, with no empty group', () => {
    const one = (kind: BoardFindingKind, n: number): BoardFinding => ({
      id: `${kind}-${n}`,
      kind,
      element_ids: [id],
      facts: {},
    });
    const groups = boardGroups([one('no_credit', 1), one('off_palette', 2), one('no_credit', 3)]);
    expect(groups.map((g) => [g.kind, g.items.length])).toEqual([
      ['off_palette', 1],
      ['no_credit', 2],
    ]);
  });

  it('says Tatva AI in full, shows no score, and uses no long dash', () => {
    const all = [
      ...Object.values(BOARD_CHECK_WORDS).map((w) => (typeof w === 'string' ? w : w(2))),
      boardCheckedLine(BoardCheckArea.options),
      ...BoardFindingKind.options.flatMap((k) => [
        text(k),
        boardGroupTitle(k, 1),
        boardGroupTitle(k, 2),
      ]),
    ].join('\n');
    expect(all).not.toMatch(/[–—]|score|%/i);
    expect(all.replace(/Tatva AI|another AI tool/g, '')).not.toMatch(/\bAI\b/);
  });
});

describe('board check contract', () => {
  it('a finding names items, and an essential names its slot instead', () => {
    const ok = (f: object) => BoardFinding.safeParse({ id: 'x-1', facts: {}, ...f }).success;
    expect(ok({ kind: 'no_credit', element_ids: [id] })).toBe(true);
    expect(ok({ kind: 'no_credit', element_ids: [] })).toBe(false);
    expect(ok({ kind: 'missing_essential', element_ids: [], facts: { slot: 'rug' } })).toBe(true);
    expect(ok({ kind: 'missing_essential', element_ids: [] })).toBe(false);
    expect(Object.keys(BoardCheckResult.shape)).not.toContain('score');
  });

  it('staff essentials take catalogue categories only', () => {
    const parse = (categories: string[]) =>
      BoardCheckEssentialsSetting.safeParse({
        living: [{ slot: 'rug', label: 'Rug', categories }],
      }).success;
    expect(parse(['rug'])).toBe(true);
    expect(parse([])).toBe(true);
    expect(parse(['lamp'])).toBe(false);
    expect(BoardCheckEssentialsSetting.safeParse({ garage: [] }).success).toBe(false);
  });
});
