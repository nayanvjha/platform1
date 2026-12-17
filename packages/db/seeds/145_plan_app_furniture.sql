-- Seed 145 (P2.13 design parity, screen 066, 13 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- * features.plan_app_furniture: stored off. The phone plan editor draws furniture and replaces a
--   piece only with this switch on; the web keeps its own switch (PLAN_STUDIO_FURNITURE). The
--   registry keeps the stored switch in local and staging too (testingDefault false), so this row
--   keeps it off everywhere until staff turn it on.
INSERT INTO settings (key, value, description) VALUES
  ('features.plan_app_furniture', '{"enabled":false}',
   'P2.13: furniture in the phone plan editor (draw, select, replace); off until staff turn it on')
ON CONFLICT (key) DO NOTHING;
