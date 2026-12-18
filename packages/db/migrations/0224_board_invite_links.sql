-- 0224 board invite links (PT-05 part 2, TATVA-MVP-EXPERIENCE, 19 Dec 2026). The owner may copy a
-- link that lets a signed-in member join the board as a viewer (FR-2): single board, view only,
-- expires 7 days after it is made, revocable, at most 10 made per board per day (section 11).
--
-- * A table of its own, not `board_shares` kind 'link': installed phones read the share list
--   strictly with a conversation on every row, so a link row there would break them.
-- * Only the SHA-256 of the token is stored; the token is shown once, to the owner.
-- * Joining through a link writes an active `board_members` row (role viewer) and the usual
--   'member_joined' line; the activity list also records privacy changes.
--
-- Rollback (forward-only migrator): a later migration DROPs board_invite_links and restores the
-- activity CHECK. Switch `mvx_board_collab` off answers 404 on every link route.

CREATE TABLE board_invite_links (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id    uuid        NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  token_hash  text        NOT NULL,
  created_by  uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  CONSTRAINT board_invite_links_hash_ck   CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT board_invite_links_expiry_ck CHECK (expires_at > created_at)
);
CREATE UNIQUE INDEX board_invite_links_token_uq ON board_invite_links (token_hash);
CREATE INDEX board_invite_links_board_idx ON board_invite_links (board_id, created_at DESC);

ALTER TABLE board_activity DROP CONSTRAINT board_activity_kind_ck;
ALTER TABLE board_activity ADD CONSTRAINT board_activity_kind_ck CHECK (kind IN ('member_invited',
  'member_joined', 'member_role_changed', 'member_removed', 'member_left', 'items_added',
  'privacy_changed'));

GRANT SELECT, INSERT, UPDATE, DELETE ON board_invite_links TO tatva_app, tatva_admin, tatva_worker;

-- Notice codes may have three digits (NTF-100 and up): NTF-01 to NTF-99 are all taken or reserved by
-- the notification catalogue. PT-05's board invitation is NTF-100. The API leaves three-digit notices
-- out of the list for builds that do not name `notice_long_code` (they parse two digits only).
ALTER TABLE notifications DROP CONSTRAINT notifications_event_code_ck;
ALTER TABLE notifications ADD CONSTRAINT notifications_event_code_ck
  CHECK (event_code ~ '^NTF-[0-9]{2,3}$');
