-- 0180 design parity R-05-snag (15 Dec 2026): a snag's due date is optional (screen 097 V6, V7 and D2).
-- The reference shows a snag card with no due line and calls the date optional, while 0119 made
-- `project_issues.due_date` required, so that card could not exist. Uses this programme's claimed
-- block (0180-0189, 00-CROSS-RUN-COLLISIONS.md).
--
-- Additive only: every existing row keeps its date. A snag with no date is never overdue (the
-- API's `due_date < today` tests are false for NULL), sorts by when it was raised as before, and
-- the admin overdue list leaves it out. The (owner_user_id, due_date) index still serves the
-- overdue reads; Postgres indexes NULLs.
ALTER TABLE project_issues ALTER COLUMN due_date DROP NOT NULL;
