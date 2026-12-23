-- 0396 Where a reference picture came from (AI-07, TATVA-MVP-EXPERIENCE, 23 Dec 2026). Additive only.
--
-- A reference is always the member's own private `ai_reference` file. When it was taken from a saved
-- idea or an item on a moodboard, `source` keeps which one ({"kind","id"}, and "document_id" for a
-- moodboard item), so the result can say what it was based on. Ids only: no words and no address.
-- The row leaves with its project and its member (cascade), so erasure needs nothing new.
--
-- Rollback (forward-only migrator): nothing reads the column while features.mvx_ai_references is
-- off; a later migration drops it.

ALTER TABLE workspace_references
  ADD COLUMN source jsonb,
  ADD CONSTRAINT workspace_references_source_ck
    CHECK (source IS NULL OR source ->> 'kind' IN ('idea', 'moodboard_item'));
