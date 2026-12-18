import { z } from './zod';

/**
 * PT-05 collaborative boards (`mvx_board_collab`): the owner invites family members by phone number
 * and a chosen professional, each as viewer, commenter or editor. Collaborators never invite
 * others, never change privacy and never delete the board. A stranger reads 404, never 403; a member
 * below the role a route needs reads 403. Everything here has its own path and shape: installed
 * phones parse `BoardDetail` and `BoardCard` strictly.
 */

const id = z.uuid();

export const BOARD_MEMBER_ROLES = ['viewer', 'commenter', 'editor'] as const;
export const BoardMemberRole = z.enum(BOARD_MEMBER_ROLES);
export type BoardMemberRole = z.infer<typeof BoardMemberRole>;

/** The caller's place on a board: the owner, or a collaborator's role. */
export const BoardViewerRole = z.enum(['owner', ...BOARD_MEMBER_ROLES]);
export type BoardViewerRole = z.infer<typeof BoardViewerRole>;

/** At most this many people on one board, the owner included (FR-10). */
export const BOARD_MEMBERS_MAX = 8;

/** Phone numbers as a person types them; the server normalises and never echoes them. */
const PhoneText = z.string().trim().min(6).max(20);

/**
 * `POST /boards/{id}/members`: a family member by phone number (any role), or a professional by
 * their professional id, picked from a conversation or their profile (commenter or editor only).
 * The answer is the same whether or not the number has an account (FR-2, section 11).
 */
export const InviteBoardMember = z.union([
  z.object({ phone: PhoneText, role: BoardMemberRole }).strict(),
  z.object({ professional_id: id, role: z.enum(['commenter', 'editor']) }).strict(),
]);
export type InviteBoardMember = z.infer<typeof InviteBoardMember>;

export const InvitationSent = z.object({ status: z.literal('sent') }).strict();
export type InvitationSent = z.infer<typeof InvitationSent>;

export const PatchBoardMember = z.object({ role: BoardMemberRole }).strict();
export type PatchBoardMember = z.infer<typeof PatchBoardMember>;

export const BoardMember = z
  .object({
    user_id: id,
    /** As the members already see it; never a phone number. */
    name: z.string().min(1).max(120),
    role: BoardViewerRole,
    status: z.enum(['invited', 'active']),
    is_professional: z.boolean(),
  })
  .strict();
export type BoardMember = z.infer<typeof BoardMember>;

/** `GET /boards/{id}/members`: the owner first, then collaborators by when they were asked. */
export const BoardMembers = z
  .object({
    board_id: id,
    viewer_role: BoardViewerRole,
    members: z.array(BoardMember).max(BOARD_MEMBERS_MAX),
  })
  .strict();
export type BoardMembers = z.infer<typeof BoardMembers>;

/** `GET /boards/invitations`: boards the caller was invited to and has not answered. */
export const BoardInvitations = z
  .object({
    data: z.array(
      z
        .object({
          board_id: id,
          board_name: z.string(),
          owner_name: z.string(),
          role: BoardMemberRole,
          invited_at: z.iso.datetime({ offset: false }),
        })
        .strict(),
    ),
  })
  .strict();
export type BoardInvitations = z.infer<typeof BoardInvitations>;

/** `GET /boards/shared-with-me`: boards where the caller is an active collaborator. */
export const SharedWithMe = z
  .object({
    data: z.array(
      z
        .object({
          board_id: id,
          name: z.string(),
          owner_name: z.string(),
          role: BoardMemberRole,
          item_count: z.number().int().min(0),
        })
        .strict(),
    ),
  })
  .strict();
export type SharedWithMe = z.infer<typeof SharedWithMe>;

export const BoardActivityKind = z.enum([
  'member_invited',
  'member_joined',
  'member_role_changed',
  'member_removed',
  'member_left',
  'items_added',
  'privacy_changed',
]);
export type BoardActivityKind = z.infer<typeof BoardActivityKind>;

/** `GET /boards/{id}/activity`: the newest 50 lines members see under "Recent" (FR-8). */
export const BoardActivity = z
  .object({
    board_id: id,
    data: z.array(
      z
        .object({
          id,
          kind: BoardActivityKind,
          /** The member who did it, as members see them; null once their account is gone. */
          actor_name: z.string().nullable(),
          /** The member it was about, for member lines; null otherwise. */
          subject_name: z.string().nullable(),
          role: BoardMemberRole.nullable(),
          count: z.number().int().min(1).nullable(),
          /** The new privacy, for a 'privacy_changed' line; null otherwise. */
          privacy: z.enum(['private', 'collaborative', 'link', 'public']).nullable(),
          created_at: z.iso.datetime({ offset: false }),
        })
        .strict(),
    ),
  })
  .strict();
export type BoardActivity = z.infer<typeof BoardActivity>;

/** The roles in order; a member may do what their role and every lower role allow. */
export const BOARD_ROLE_RANK: Record<BoardViewerRole, number> = {
  viewer: 0,
  commenter: 1,
  editor: 2,
  owner: 3,
};

/** Whether `role` is at least `min` (the pure role table, PT-05 FR-1). */
export function boardRoleAtLeast(role: BoardViewerRole, min: BoardViewerRole): boolean {
  return BOARD_ROLE_RANK[role] >= BOARD_ROLE_RANK[min];
}

// ---------------------------------------------------------------------------------------------
// PT-05 part 2: privacy, view-only invite links, "Added by", declining an invitation.

/**
 * FR-6. `private` (the default) is the owner alone or with people already invited; `collaborative`
 * is invite only; `link` also lets anyone with a live link join as a viewer; `public` is a listing,
 * refused with BOARD_PUBLISH_NOT_OPEN until PT-08 checks the rights on every item.
 */
export const BOARD_PRIVACY = ['private', 'collaborative', 'link', 'public'] as const;
export const BoardPrivacy = z.enum(BOARD_PRIVACY);
export type BoardPrivacy = z.infer<typeof BoardPrivacy>;

/** `GET /boards/{id}/privacy` (any member) and the answer of `PUT` (owner only). */
export const BoardPrivacyState = z
  .object({ board_id: id, privacy: BoardPrivacy, viewer_role: BoardViewerRole })
  .strict();
export type BoardPrivacyState = z.infer<typeof BoardPrivacyState>;

export const SetBoardPrivacy = z.object({ privacy: BoardPrivacy }).strict();
export type SetBoardPrivacy = z.infer<typeof SetBoardPrivacy>;

/** A link invite lives 7 days (FR-2) and at most 10 are made per board per day (section 11). */
export const BOARD_INVITE_LINK_DAYS = 7;
export const BOARD_INVITE_LINKS_PER_DAY = 10;

/** The token in a link invite: 32 random bytes, base64url, shown once to the owner. */
export const BoardInviteToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const BoardInviteLink = z
  .object({
    id,
    created_at: z.iso.datetime({ offset: false }),
    expires_at: z.iso.datetime({ offset: false }),
  })
  .strict();
export type BoardInviteLink = z.infer<typeof BoardInviteLink>;

/** `GET /boards/{id}/invite-links` (owner only): the live links, newest first; never a token. */
export const BoardInviteLinks = z.object({ board_id: id, data: z.array(BoardInviteLink) }).strict();
export type BoardInviteLinks = z.infer<typeof BoardInviteLinks>;

/** `POST /boards/{id}/invite-links` (owner only): the one time the token is shown. */
export const BoardInviteLinkCreated = z
  .object({
    id,
    token: BoardInviteToken,
    /** The path a phone opens: `/boards/join/{token}`. */
    path: z.string().regex(/^\/boards\/join\/[A-Za-z0-9_-]{43}$/),
    expires_at: z.iso.datetime({ offset: false }),
    privacy: BoardPrivacy,
  })
  .strict();
export type BoardInviteLinkCreated = z.infer<typeof BoardInviteLinkCreated>;

/** `POST /boards/join/{token}`: the board the caller now views (or already had a place on). */
export const BoardJoined = z.object({ board_id: id, role: BoardViewerRole }).strict();
export type BoardJoined = z.infer<typeof BoardJoined>;

/**
 * `GET /boards/{id}/added-by` (any member): items a collaborator added, with their name as members
 * see it (FR-5 "Added by"). Items the owner added are not listed. A separate read, because
 * installed phones parse board items strictly.
 */
export const BoardAddedBy = z
  .object({
    board_id: id,
    data: z.array(z.object({ item_id: id, name: z.string().min(1).max(120) }).strict()),
  })
  .strict();
export type BoardAddedBy = z.infer<typeof BoardAddedBy>;
