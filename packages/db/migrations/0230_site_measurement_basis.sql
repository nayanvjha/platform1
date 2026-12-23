-- 0230 (PS-03, 19 Dec 2026): what a site reading was measured between. Additive and nullable; no
-- backfill. A row with no basis is a legacy centre-to-centre reading (installed builds). An
-- inside-face reading names the closed room it was read from (a room id inside the plan scene).
ALTER TABLE site_measurements
  ADD COLUMN basis text NULL,
  ADD COLUMN room_id text NULL;

ALTER TABLE site_measurements
  ADD CONSTRAINT site_measurements_basis_check
    CHECK (basis IS NULL OR basis IN ('inside_face', 'centre_line_legacy')),
  ADD CONSTRAINT site_measurements_room_check
    CHECK ((basis = 'inside_face' AND room_id IS NOT NULL)
        OR (basis IS DISTINCT FROM 'inside_face' AND room_id IS NULL)),
  ADD CONSTRAINT site_measurements_room_id_length CHECK (room_id IS NULL OR length(room_id) <= 80);
