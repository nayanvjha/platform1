-- 0250 export footer and item list for canvas PDF exports (MB-09, 19 Dec 2026). Forward-only, additive.
-- * `canvas_exports.footer`: draw the footer band (title, date, "Made on Tatva", and the Tatva AI
--   label when the moodboard holds a Tatva AI item). Default false: old exports and old clients are unchanged.
-- * `canvas_exports.item_list`: a PDF gets a last page "What is on this moodboard" (products, no price).
-- Rollback: ALTER TABLE canvas_exports DROP COLUMN footer, DROP COLUMN item_list (nothing reads them while
-- mvx_moodboard_share is off).
ALTER TABLE canvas_exports
  ADD COLUMN footer    boolean NOT NULL DEFAULT false,
  ADD COLUMN item_list boolean NOT NULL DEFAULT false;
