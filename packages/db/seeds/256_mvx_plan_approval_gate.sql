-- Seed 256 (PS-05, plan approval gate, 19 Dec 2026). Idempotent; runs in every environment. No
-- personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_plan_approval_gate: a plan version with an error finding (recomputed) cannot be
-- marked professionally reviewed, issued for construction or given execution approval. Stored off
-- until the refusal walks pass.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_plan_approval_gate', '{"enabled":false}',
   'PS-05: plan versions with an error cannot be reviewed as ready, issued for construction or approved; off until the walks pass')
ON CONFLICT (key) DO NOTHING;
