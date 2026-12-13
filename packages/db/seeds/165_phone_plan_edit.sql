-- Seed 165 (AHS-P08.2 step 1, plan editing on the phone, 13 Dec 2026).
-- Idempotent; runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a
-- reseed never undoes a staff change.
-- * features.phone_plan_edit: stored off. Founder decision D-AHS-17: phone plan editing has its own
--   switch that staff can turn off with no store release or app update. The registry keeps the stored
--   switch in local and staging too (testingDefault false) and it requires plan_app_viewer. The phone
--   reads it through GET /app/features; there is no server gate (PUT /plans/{id} is shared with the
--   web and checks write access). On only after the founder's phone walk.
INSERT INTO settings (key, value, description) VALUES
  ('features.phone_plan_edit', '{"enabled":false}',
   'AHS-P08.2: plan editing on the phone (D-AHS-17); off until the founder''s phone walk')
ON CONFLICT (key) DO NOTHING;
