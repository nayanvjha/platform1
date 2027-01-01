-- 0482 A library picture as a Tatva AI reference (2 Jan 2027). Widens one check; no data changes.
--
-- A reference may now come from a picture of the Design Library: `source` is
-- {"kind": "collection_item", "id": the collection item}. Ids only, as in 0396.
--
-- Rollback (forward-only migrator): a server from before this reads the rows, but would name the new
-- kind to apps that do not know it, so first clear it:
--   UPDATE workspace_references SET source = NULL WHERE source ->> 'kind' = 'collection_item';

ALTER TABLE workspace_references
  DROP CONSTRAINT workspace_references_source_ck,
  ADD CONSTRAINT workspace_references_source_ck
    CHECK (source IS NULL OR source ->> 'kind' IN ('idea', 'moodboard_item', 'collection_item'));
