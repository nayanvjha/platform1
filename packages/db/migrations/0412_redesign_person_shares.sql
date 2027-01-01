-- 0412 sending one version of a room design to a person on the home project (AI-12 FR-5,
-- TATVA-MVP-EXPERIENCE, 27 Dec 2026).
--
-- * `redesign_shares.kind` gains `member`: one version sent to one person, with an optional note.
-- * `recipient_user_id` names that person and `note` holds the words sent with it. Both are only on a
--   `member` row, which has no token, no conversation and no end date.
-- * One live send of a version per person, so sending again reuses it.
--
-- Whether the person may still open it (on the project, not blocked) is checked at every read.
--
-- Rollback (forward-only migrator): a later migration deletes the `member` rows, restores the 0065
-- checks and drops the two columns and the indexes. Older api builds never write or read a `member`
-- row, and their "stop sharing" ends it with the rest because it goes by version.

ALTER TABLE redesign_shares
  ADD COLUMN recipient_user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  ADD COLUMN note              text,
  DROP CONSTRAINT redesign_shares_kind_check,
  ADD CONSTRAINT redesign_shares_kind_check CHECK (kind IN ('link', 'conversation', 'member')),
  DROP CONSTRAINT redesign_shares_kind_ck,
  ADD CONSTRAINT redesign_shares_kind_ck CHECK (
    (kind = 'link' AND token_hash IS NOT NULL AND expires_at IS NOT NULL
      AND conversation_id IS NULL AND recipient_user_id IS NULL)
    OR (kind = 'conversation' AND token_hash IS NULL AND expires_at IS NULL
      AND conversation_id IS NOT NULL AND recipient_user_id IS NULL)
    OR (kind = 'member' AND token_hash IS NULL AND expires_at IS NULL
      AND conversation_id IS NULL AND recipient_user_id IS NOT NULL)),
  ADD CONSTRAINT redesign_shares_note_ck CHECK (
    note IS NULL OR (kind = 'member' AND char_length(note) BETWEEN 1 AND 300)),
  ADD CONSTRAINT redesign_shares_self_ck CHECK (recipient_user_id IS DISTINCT FROM created_by);
CREATE UNIQUE INDEX redesign_shares_member_uq ON redesign_shares (version_id, recipient_user_id)
  WHERE kind = 'member' AND revoked_at IS NULL;
CREATE INDEX redesign_shares_recipient_idx ON redesign_shares (recipient_user_id)
  WHERE recipient_user_id IS NOT NULL;
