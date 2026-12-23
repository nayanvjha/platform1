-- 0335 who wrote a shortlist note (HZ-08, 23 Dec 2026). Additive only.
-- Any member who can edit a project may write the note on an entry another member added, so the
-- entry's `added_by_user_id` does not say whose words the note holds. The author is kept beside it,
-- and the account-deletion job (J-10, as tatva_worker) clears the notes an erased member wrote.
-- Nullable with no paired check: an older api build writes a note without naming its author.
--
-- Rollback (forward-only migrator): a later migration drops the column and revokes the grant.

ALTER TABLE project_shortlist
  ADD COLUMN note_author_user_id uuid REFERENCES users(id);

-- Notes written before this column: the person who added the entry is the best record there is.
UPDATE project_shortlist SET note_author_user_id = added_by_user_id WHERE note IS NOT NULL;

GRANT UPDATE (note, note_author_user_id) ON project_shortlist TO tatva_worker;
