-- 0361 a professional asked to look at one moodboard (MB-07, 23 Dec 2026). Forward-only, additive.
-- A `canvas_shares` row with an invitee opens that moodboard, and only it, to that signed-in person, by
-- the row's role, until it ends or is taken back. It has no usable link: its token is never given out.
-- Old rows and links are unchanged (NULL). Account deletion removes the rows of the person who left:
-- as the one asked (this cascade, and apps/worker/src/jobs/deletion.ts) and as the one who asked.
-- Rollback: ALTER TABLE canvas_shares DROP COLUMN invitee_user_id (turn mvx_moodboard_notes off first).
ALTER TABLE canvas_shares ADD COLUMN invitee_user_id uuid REFERENCES users(id) ON DELETE CASCADE;
-- One open invitation for each person and moodboard.
CREATE UNIQUE INDEX canvas_shares_invitee_uq ON canvas_shares (document_id, invitee_user_id)
  WHERE invitee_user_id IS NOT NULL AND revoked_at IS NULL;
CREATE INDEX canvas_shares_invitee_idx ON canvas_shares (invitee_user_id) WHERE invitee_user_id IS NOT NULL;
