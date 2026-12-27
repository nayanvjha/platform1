import { describe, expect, it } from 'vitest';
import { joinAdds, type ActivityRow } from './activity-lines';

const row = (minute: number, over: Partial<ActivityRow> = {}): ActivityRow => ({
  id: `id-${minute}`,
  kind: 'items_added',
  actor_user_id: 'asha',
  actor_name: 'Asha',
  subject_name: null,
  role: null,
  count: 1,
  section_name: 'Kitchen',
  ideas: true,
  created_at: new Date(Date.UTC(2026, 11, 27, 10, minute)).toISOString(),
  ...over,
});
const shape = (rows: ActivityRow[]) => rows.map((r) => [r.id, r.count, r.section_name]);

describe('joinAdds (PT-05 FR-8)', () => {
  it('joins neighbouring adds by one person into one section, under the newest', () => {
    expect(shape(joinAdds([row(30), row(20), row(10)], 50))).toEqual([['id-30', 3, 'Kitchen']]);
  });

  it('a visit longer than an hour still joins while no gap is over an hour', () => {
    expect(shape(joinAdds([row(100), row(50), row(0)], 50))).toEqual([['id-100', 3, 'Kitchen']]);
    expect(joinAdds([row(100), row(0)], 50)).toHaveLength(2);
  });

  it('keeps another section, another person, another kind and a former member apart', () => {
    expect(joinAdds([row(3), row(2, { section_name: null })], 50)).toHaveLength(2);
    expect(joinAdds([row(3), row(2, { actor_user_id: 'ravi' }), row(1)], 50)).toHaveLength(3);
    expect(joinAdds([row(3), row(2, { kind: 'member_left', count: null })], 50)).toHaveLength(2);
    const gone = { actor_user_id: null, actor_name: null };
    expect(joinAdds([row(3, gone), row(2, gone)], 50)).toHaveLength(2);
  });

  it('says ideas only when every one is, and leaves the stored rows alone', () => {
    const rows = [row(3), row(2, { ideas: false })];
    expect(joinAdds(rows, 50)[0]).toMatchObject({ count: 2, ideas: false });
    expect(rows[0]!.count).toBe(1);
  });

  it('stops at the number of lines asked, after joining into the last one', () => {
    const rows = [row(9, { section_name: 'Bath' }), row(8), row(7), row(6, { section_name: null })];
    expect(shape(joinAdds(rows, 2))).toEqual([
      ['id-9', 1, 'Bath'],
      ['id-8', 2, 'Kitchen'],
    ]);
  });
});
