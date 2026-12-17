-- 0190 (SMC-04): the part of a picture worth keeping, for a suggested crop on the canvas.
-- Shares of the picture plus how it was worked out: {x, y, w, h, method, version}. Null: not worked
-- out yet. Additive and nullable; dropping the column reverses it.
ALTER TABLE file_features ADD COLUMN focus_box jsonb;
COMMENT ON COLUMN file_features.focus_box IS
  'SMC-04: {x,y,w,h} shares of the picture, with method and version; code only, never a person''s data';
