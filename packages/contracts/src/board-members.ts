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
          /** Adds made one after another by one person are one line, so this may be more than 1. */
          count: z.number().int().min(1).nullable(),
          /**
           * The section the items went to ("Asha added 3 ideas to Kitchen"), and whether they are all
           * ideas. Only for a client that sent `CLIENT_FEATURE.boardActivity`.
           */
          section_name: z.string().nullable().optional(),
          ideas: z.boolean().optional(),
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

/** `GET /boards/{id}/added-by` (FR-5): who added each item not added by the owner. */
export const BoardAddedBy = z
  .object({
    board_id: id,
    items: z.array(
      z
        .object({
          item_id: id,
          name: z.string().min(1).max(120),
          /** True when the caller added it: an editor may remove only these. */
          mine: z.boolean(),
        })
        .strict(),
    ),
  })
  .strict();
export type BoardAddedBy = z.infer<typeof BoardAddedBy>;

/** How long an invite link lets people join (FR-2). */
export const BOARD_INVITE_LINK_DAYS = 7;

/**
 * `POST /boards/{id}/invite-link` (owner): a new view-only link; any earlier one stops working. The
 * token is shown once, here, and never again (only its hash is kept).
 */
export const BoardInviteLink = z
  .object({
    token: z.string().min(32).max(128),
    expires_at: z.iso.datetime({ offset: false }),
  })
  .strict();
export type BoardInviteLink = z.infer<typeof BoardInviteLink>;

/** `POST /boards/invite-links/join`: the token travels in the body, never in an address. */
export const JoinBoardByLink = z.object({ token: z.string().min(32).max(128) }).strict();
export type JoinBoardByLink = z.infer<typeof JoinBoardByLink>;

/**
 * PT-05 FR-6: `GET /shared/board/{token}`, what anyone with a live link reads without signing in. No
 * ids of people, no owner's name, no notes about single items. A private Tatva AI picture and a shop
 * product come as words only; `label` and `credit` must be shown with their picture.
 */
export const BoardLinkItem = z
  .object({
    kind: z.enum(['picture', 'note', 'colour', 'words']),
    title: z.string().max(200).nullable(),
    by: z.string().max(120).nullable(),
    image: z
      .object({
        url: z.string().min(1),
        width: z.number().int().positive().nullable(),
        height: z.number().int().positive().nullable(),
        alt: z.string(),
      })
      .strict()
      .nullable(),
    label: z.enum(['made_with_ai', 'sample', 'product_photo']).nullable(),
    credit: z.object({ text: z.string(), url: z.url().nullable() }).strict().nullable(),
    note: z.string().max(500).nullable(),
    colour: z
      .string()
      .regex(/^#[0-9a-f]{6}$/)
      .nullable(),
  })
  .strict();
export type BoardLinkItem = z.infer<typeof BoardLinkItem>;

export const BoardLinkView = z
  .object({
    name: z.string().min(1).max(60),
    expires_at: z.iso.datetime({ offset: false }),
    items: z.array(BoardLinkItem),
  })
  .strict();
export type BoardLinkView = z.infer<typeof BoardLinkView>;

export const JoinedBoard = z.object({ board_id: id, role: BoardMemberRole }).strict();
export type JoinedBoard = z.infer<typeof JoinedBoard>;

/** FR-6: privacy in words. `public` is refused (422 CANNOT_PUBLISH) until PT-08. */
export const BoardPrivacy = z.enum(['private', 'collaborative', 'link', 'public']);
export type BoardPrivacy = z.infer<typeof BoardPrivacy>;

export const SetBoardPrivacy = z.object({ privacy: BoardPrivacy }).strict();
export type SetBoardPrivacy = z.infer<typeof SetBoardPrivacy>;

/** `GET/PUT /boards/{id}/privacy`: the board's privacy and whether a live invite link exists. */
export const BoardPrivacyState = z
  .object({
    board_id: id,
    privacy: BoardPrivacy,
    link_expires_at: z.iso.datetime({ offset: false }).nullable(),
  })
  .strict();
export type BoardPrivacyState = z.infer<typeof BoardPrivacyState>;

/** PT-05 "Can comment": a comment on a shared board or on one item of it. */
export const BOARD_COMMENT_MAX = 1000;
export const BOARD_COMMENTS_PAGE = 50;

/** `GET /boards/{id}/comments`: `before` is the last page's `next_before`. */
export const BoardCommentsQuery = z.object({ before: id.optional() }).strict();
export type BoardCommentsQuery = z.infer<typeof BoardCommentsQuery>;

/** `POST /boards/{id}/comments`: in any language; about the board, or one item on it. */
export const CreateBoardComment = z
  .object({ body: z.string().trim().min(1).max(BOARD_COMMENT_MAX), item_id: id.optional() })
  .strict();
export type CreateBoardComment = z.infer<typeof CreateBoardComment>;

export const BoardComment = z
  .object({
    id,
    /** The item it is about, while that item is on this board. */
    item_id: id.nullable(),
    /** True for a comment made on an item, also after the item has gone. */
    on_item: z.boolean(),
    /** As the members see them; null once their account is gone. */
    author_name: z.string().min(1).max(120).nullable(),
    mine: z.boolean(),
    /** The person who wrote it, or the board's owner. */
    can_delete: z.boolean(),
    body: z.string().min(1).max(BOARD_COMMENT_MAX),
    created_at: z.iso.datetime({ offset: false }),
  })
  .strict();
export type BoardComment = z.infer<typeof BoardComment>;

/** The newest first. `can_comment` false (a viewer, or anyone who joined by link) shows no box. */
export const BoardComments = z
  .object({
    board_id: id,
    can_comment: z.boolean(),
    data: z.array(BoardComment).max(BOARD_COMMENTS_PAGE),
    next_before: id.nullable(),
  })
  .strict();
export type BoardComments = z.infer<typeof BoardComments>;
