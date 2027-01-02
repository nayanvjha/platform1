-- 0484 Which rule measured a file's colour families (2 Jan 2027). One new column.
--
-- The first rule gave a warm tan or wood colour to the nearest family, which was often Sage, a green.
-- The worker now measures with rule 2 and measures again every file whose rows are older. Until it has
-- done so (within the hour) the old rows stay and are read as before. An older worker writes rule 1 by
-- default, so nothing it measures during a release is missed.
--
-- Rollback (forward-only migrator): nothing to do. Older code never reads the column.

ALTER TABLE file_colour_families ADD COLUMN rule smallint NOT NULL DEFAULT 1;
