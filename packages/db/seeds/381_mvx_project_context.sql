-- Seed 381 (INT-01, the project context, 22 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_project_context: the project chip and prefill in the tools. Off until the phone walk.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_project_context', '{"enabled":false}',
   'INT-01: tools name the project they save into and prefill from it; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
