import { describe, expect, it } from 'vitest';
import {
  BOARD_MEMBER_ROLES,
  boardRoleAtLeast,
  InviteBoardMember,
  type BoardViewerRole,
} from './board-members';

const ALL: BoardViewerRole[] = [...BOARD_MEMBER_ROLES, 'owner'];

describe('board roles (PT-05 FR-1)', () => {
  it('each role may do what it and every lower role allow, and nothing above', () => {
    const table = ALL.map((r) => ALL.map((min) => boardRoleAtLeast(r, min)));
    expect(table).toEqual([
      [true, false, false, false], // viewer
      [true, true, false, false], // commenter
      [true, true, true, false], // editor
      [true, true, true, true], // owner
    ]);
  });

  it('a professional is never invited as a viewer, and owner is not a role to give', () => {
    const pro = '00000000-0000-4000-8000-000000000001';
    expect(InviteBoardMember.safeParse({ professional_id: pro, role: 'viewer' }).success).toBe(
      false,
    );
    expect(InviteBoardMember.safeParse({ professional_id: pro, role: 'editor' }).success).toBe(
      true,
    );
    expect(InviteBoardMember.safeParse({ phone: '9876543210', role: 'owner' }).success).toBe(false);
    expect(InviteBoardMember.safeParse({ phone: '9876543210', role: 'viewer' }).success).toBe(true);
  });
});
