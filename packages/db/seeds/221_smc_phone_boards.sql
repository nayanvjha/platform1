-- Seed 221 (SMC-06, boards and canvases on the phone, 17 Dec 2026).
-- Idempotent; runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a
-- reseed never undoes a staff change.
-- * features.smc_phone_boards: stored off. Off: the phone canvas is as it was. On only after the
--   founder's walk on the iPhone and the low-end Android.
INSERT INTO settings (key, value, description) VALUES
  ('features.smc_phone_boards', '{"enabled":false}',
   'SMC-06: Plan this, templates and the restore question on the phone canvas; off until the founder''s walk')
ON CONFLICT (key) DO NOTHING;
