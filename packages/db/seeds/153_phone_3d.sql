-- Seed 153 (AHS-P08.2, phone 3D plan viewer, 12 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- * features.phone_3d: stored off. Checkpoint 11 C9: the phone gets its own 3D switch, separate
--   from `editor_3d`. The registry keeps the stored switch in local and staging too
--   (testingDefault false), so this row keeps the phone viewer off everywhere until the founder's
--   phone walk (AHS-P08.1) settles D-AHS-08.
INSERT INTO settings (key, value, description) VALUES
  ('features.phone_3d', '{"enabled":false}',
   'AHS-P08.2: the 3D tab of the phone plan viewer (the web 3D view in a WebView); off until the founder''s phone walk')
ON CONFLICT (key) DO NOTHING;
