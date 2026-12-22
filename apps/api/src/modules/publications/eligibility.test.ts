import { describe, expect, it } from 'vitest';
import { canonicalContent, checkTicked, type BoardItemRow } from './eligibility';

const OWNER = 'owner';
const row = (id: string, o: Partial<BoardItemRow> = {}): BoardItemRow => ({
  id,
  kind: 'note',
  state_ok: true,
  note_text: `note ${id}`,
  swatch: null,
  label_text: null,
  added_by_user_id: OWNER,
  ...o,
});

describe('checkTicked (PT-08 FR-3)', () => {
  it("accepts the owner's notes, colours and labels", () => {
    const rows = [
      row('a'),
      row('b', {
        kind: 'colour_swatch',
        note_text: null,
        swatch: { hex: '#C9A87A', name: 'Gold' },
      }),
      row('c', { kind: 'label', note_text: null, label_text: 'Kitchen' }),
    ];
    const out = checkTicked(['a', 'b', 'c'], rows, OWNER);
    expect(out.refused).toEqual([]);
    expect(out.eligible.map((e) => e.content.kind)).toEqual(['note', 'swatch', 'label']);
  });

  it('refuses each other case with its own reason', () => {
    const rows = [
      row('photo', { kind: 'own_photo', note_text: null }),
      row('idea', { kind: 'idea', note_text: null }),
      row('product', { kind: 'product', note_text: null }),
      row('theirs', { added_by_user_id: 'someone-else' }),
      row('gone', { state_ok: false }),
    ];
    const out = checkTicked(['photo', 'idea', 'product', 'theirs', 'gone', 'forged'], rows, OWNER);
    expect(out.eligible).toEqual([]);
    expect(out.refused).toEqual([
      { item_id: 'photo', reason: 'kind_not_supported' },
      { item_id: 'idea', reason: 'kind_not_supported' },
      { item_id: 'product', reason: 'kind_not_supported' },
      { item_id: 'theirs', reason: 'not_yours' },
      { item_id: 'gone', reason: 'gone' },
      { item_id: 'forged', reason: 'not_on_board' },
    ]);
  });

  it('ticks nothing twice', () => {
    expect(checkTicked(['a', 'a'], [row('a')], OWNER).eligible).toHaveLength(1);
  });

  it('hashes the same content the same way', () => {
    const a = checkTicked(['a'], [row('a')], OWNER).eligible.map((e) => e.content);
    expect(canonicalContent(a)).toBe(canonicalContent([{ kind: 'note', text: 'note a' }]));
  });
});
