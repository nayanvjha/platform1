-- 0409 report a comment on a moodboard (MB-07 section 11, TATVA-MVP-EXPERIENCE, 27 Dec 2026). Additive.
--
-- * Anyone who can read a moodboard's comments may report another person's. It is held at the report
--   threshold (a privacy report holds at once), as a board comment is (0406), and staff hide it or
--   give it back.
-- * `hidden_at` set: only its author still reads it. The words stay for staff until it is removed.
-- * Staff read a reported comment (0080 already grants that) and set or clear the hold; they never
--   edit the words.
--
-- Rollback (forward-only migrator): enum values stay unused; a later migration may drop `hidden_at`.
-- Older api builds ignore the column, so they would show a held comment again.

ALTER TYPE report_target     ADD VALUE IF NOT EXISTS 'canvas_comment';
ALTER TYPE moderation_target ADD VALUE IF NOT EXISTS 'canvas_comment';

ALTER TABLE canvas_comments ADD COLUMN hidden_at timestamptz;

GRANT UPDATE (hidden_at) ON canvas_comments TO tatva_admin;
