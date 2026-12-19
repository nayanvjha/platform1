-- Seed 233 (PS-06, upload a plan into a home project, 19 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a
-- staff change. features.mvx_plan_upload_in_project: the web saves an uploaded plan into a chosen
-- home project (version 1 recorded as an import) and the phone viewer shows the project chip,
-- versions and "Open on a computer". Stored off until the web and phone walks pass.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_plan_upload_in_project', '{"enabled":false}',
   'PS-06: upload a plan into a home project (web save, phone chip); off until the walks pass')
ON CONFLICT (key) DO NOTHING;
