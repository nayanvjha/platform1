-- 0482 A Design Library picture as a Tatva AI reference (2 Jan 2027). Additive only.
--
-- A reference may now be taken from a picture of the Design Library. The collection item is kept in
-- its own column, not as a new kind in `source`: a server from before this copies `source` into its
-- answers as it stands, and installed apps and older web pages read its kinds closed, so a new kind
-- there would stop a design from opening after a rollback. An id only, without a foreign key, as the
-- ids in `source`. The row leaves with its project and its member (cascade).
--
-- Rollback (forward-only migrator): nothing to do. An older server never reads the column, and the
-- design opens with the reference and without where it came from.

ALTER TABLE workspace_references ADD COLUMN collection_item_id uuid;
