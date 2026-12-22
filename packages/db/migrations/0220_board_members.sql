-- 0220 board members and activity (PT-05, TATVA-MVP-EXPERIENCE, 19 Dec 2026). A board stays owned by
-- one member (boards.owner_user_id); the owner may invite family members and a chosen professional,
-- each with one role: viewer, commenter or editor. Collaborators never invite others. Additive only.
--
-- * `status` invited until the invited member accepts; only active rows grant access.
-- * At most 8 people per board including the owner (enforced by the API under the board's lock).
-- * `board_activity` is what members see under "Recent" ("Asha added 3 ideas to Kitchen"): the actor
--   and the kind of change, with names resolved when read, never copied in.
-- * No phone number is stored here: an invitation by phone resolves to the account at once, and
--   the answer never says whether the number has an account.
--
-- Rollback (forward-only migrator): a later migration DROPs board_activity and board_members and the
-- two types. Switch `mvx_board_collab` off restores owner-only access with no data loss.

CREATE TYPE board_member_role   AS ENUM ('viewer', 'commenter', 'editor');
CREATE TYPE board_member_status AS ENUM ('invited', 'active');

CREATE TABLE board_members (
  board_id        uuid                NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  user_id         uuid                NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role            board_member_role   NOT NULL,
  status          board_member_status NOT NULL DEFAULT 'invited',
  invited_by      uuid                NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_professional boolean             NOT NULL DEFAULT false,
  created_at      timestamptz         NOT NULL DEFAULT now(),
  accepted_at     timestamptz,
  PRIMARY KEY (board_id, user_id),
  CONSTRAINT board_members_accepted_ck CHECK ((status = 'active') = (accepted_at IS NOT NULL)),
  CONSTRAINT board_members_pro_role_ck CHECK (NOT is_professional OR role <> 'viewer')
);
CREATE INDEX board_members_user_idx ON board_members (user_id, status);

CREATE TABLE board_activity (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id       uuid        NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  actor_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  kind           text        NOT NULL,
  detail         jsonb       NOT NULL DEFAULT '{}'::jsonb,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT board_activity_kind_ck CHECK (kind IN ('member_invited', 'member_joined',
    'member_role_changed', 'member_removed', 'member_left', 'items_added'))
);
CREATE INDEX board_activity_board_idx ON board_activity (board_id, created_at DESC, id DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON board_members, board_activity TO tatva_app, tatva_admin, tatva_worker;
