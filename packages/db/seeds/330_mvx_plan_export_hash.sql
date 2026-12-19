-- Seed 330 (PS-04, exports name their plan, 19 Dec 2026). Idempotent; runs in every environment. No
-- personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_plan_export_hash: GLB, IFC and DXF exports carry the geometry hash of the plan
-- version they came from, and the export dialog says whether the file matches the plan on screen.
-- Stored off until the export walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_plan_export_hash', '{"enabled":false}',
   'PS-04: exports carry the plan geometry hash and the dialog says if the file matches; off until the walk')
ON CONFLICT (key) DO NOTHING;
