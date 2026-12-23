-- 0406 report a comment on a shared board (PT-05, TATVA-MVP-EXPERIENCE, 24 Dec 2026). Additive only.
--
-- * Anyone on the board may report another person's comment. It is held at the report threshold (a
--   privacy report holds at once), as a message is, and staff hide it or give it back.
-- * `hidden_at` set: only its author still reads it. The words stay for staff until it is removed.
-- * Staff read a reported comment and set or clear the hold; they never edit the words.
--
-- Rollback (forward-only migrator): enum values stay unused; a later migration may drop `hidden_at`.
-- Older api builds ignore the column.

ALTER TYPE report_target     ADD VALUE IF NOT EXISTS 'board_comment';
ALTER TYPE moderation_target ADD VALUE IF NOT EXISTS 'board_comment';

ALTER TABLE board_comments ADD COLUMN hidden_at timestamptz;

GRANT UPDATE (hidden_at) ON board_comments TO tatva_admin;
