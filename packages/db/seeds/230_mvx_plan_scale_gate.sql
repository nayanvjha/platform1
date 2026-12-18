-- Seed 230 (PS-02, real scale gate, 18 Dec 2026). Idempotent; runs in every environment. No
-- personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_plan_scale_gate: a plan counts as scaled only when every image underlay was
-- calibrated from a typed length; the server derives scaleSet from the scene. Stored off until
-- the editor part and its phone walk pass.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_plan_scale_gate', '{"enabled":false}',
   'PS-02: scale set only from a typed length (server derives scaleSet); off until the editor walk')
ON CONFLICT (key) DO NOTHING;
