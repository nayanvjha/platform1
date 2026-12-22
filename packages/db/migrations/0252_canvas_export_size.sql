-- 0252 shape presets for canvas exports (MB-09, 19 Dec 2026). Forward-only, additive.
-- `canvas_exports.size`: the page shape of a moodboard export: 4:3, A4 portrait or 9:16 (a phone story).
-- Null: the content's own size (every export before this). Read only while mvx_moodboard_share is on.
-- Rollback: ALTER TABLE canvas_exports DROP COLUMN size.
ALTER TABLE canvas_exports ADD COLUMN size text
  CONSTRAINT canvas_exports_size_ck CHECK (size IS NULL OR size IN ('4_3', 'a4', '9_16'));
