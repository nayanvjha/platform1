-- Seed 228 (AI-10, Tatva AI allowance counter, 18 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_ai_allowance is display only (the counter and the cost line on the phone); limits and
-- the per-picture ceiling are stored settings enforced by the server either way. Stored off.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_ai_allowance', '{"enabled":false}',
   'AI-10: phone allowance counter and cost line; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
