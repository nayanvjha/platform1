import { describe, expect, it } from 'vitest';
import { activityLine, roleLine } from './board-collab';

const base = {
  id: '00000000-0000-4000-8000-000000000001',
  actor_name: 'Asha',
  subject_name: 'Ravi',
  role: null,
  count: null,
  created_at: '2026-12-19T10:00:00.000Z',
} as const;

describe('board collaboration words (PT-05 web)', () => {
  it('says the role in words', () => {
    expect(roleLine('Asha Iyer', 'editor')).toBe(
      "Asha Iyer's board. You can add ideas, notes and comments.",
    );
    expect(roleLine('Asha Iyer', 'commenter')).toBe("Asha Iyer's board. You can view and comment.");
    expect(roleLine('Asha Iyer', 'viewer')).toBe("Asha Iyer's board. You can view this board.");
    expect(roleLine('Asha Iyer', 'owner')).toBe('This is your board.');
  });
  it('writes each activity kind as a sentence', () => {
    expect(activityLine({ ...base, kind: 'member_invited' })).toBe('Asha invited Ravi');
    expect(activityLine({ ...base, kind: 'member_role_changed', role: 'viewer' })).toBe(
      'Asha changed Ravi to can view',
    );
    expect(activityLine({ ...base, kind: 'items_added', count: 3 })).toBe('Asha added 3 items');
    expect(activityLine({ ...base, kind: 'member_left', actor_name: null })).toBe('Someone left');
  });
});
