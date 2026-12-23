-- 0371 where a design started (AI-01, TATVA-MVP-EXPERIENCE, 23 Dec 2026). Additive only.
--
-- `design_projects.workspace_source`: `{ "kind": "idea" | "moodboard" | "sample", "id": text }`, set
-- once when a guided design is started from an idea, a moodboard or a sample room, and only while
-- `features.mvx_ai_designer_entry` is on. An id and a kind, no words and no picture. Idea starts also
-- fill the existing `source_idea_id` and `attribution`. Goes with the design (row delete).
--
-- Rollback (forward-only migrator): nothing reads it while the switch is off; a later migration drops
-- the column.

ALTER TABLE design_projects ADD COLUMN workspace_source jsonb;
ALTER TABLE design_projects ADD CONSTRAINT design_projects_workspace_source_ck CHECK (
  workspace_source IS NULL
  OR (jsonb_typeof(workspace_source) = 'object'
      AND workspace_source ? 'id'
      AND workspace_source->>'kind' IN ('idea', 'moodboard', 'sample')));
