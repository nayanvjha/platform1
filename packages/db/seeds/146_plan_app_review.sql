-- Seed 146 (P2.18 design parity, screens 076 and 077, 13 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a
-- staff change.
-- * features.plan_app_review: stored off. The phone plan viewer offers "Review and comment" (pin
--   comments on the current version, and Approve for the project owner or professional) only with
--   this switch on. The registry keeps the stored switch in local and staging too (testingDefault
--   false), so this row keeps it off everywhere until staff turn it on.
INSERT INTO settings (key, value, description) VALUES
  ('features.plan_app_review', '{"enabled":false}',
   'P2.18: plan review with pin comments on the phone; off until staff turn it on')
ON CONFLICT (key) DO NOTHING;
