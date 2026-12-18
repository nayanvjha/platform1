-- Seed 232 (HZ-03, verification v2 claims, 18 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_pro_claims: GET and PUT /professionals/me/claims and the staff claim decision.
-- Stored off until the console checklist, the phone screens and their walks pass (D-MVX-04, which
-- claims are mandatory, is not decided: the proposal is a COA number for registration trades).
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_pro_claims', '{"enabled":false}',
   'HZ-03: claims with evidence states and staff decisions; off until the console and phone walks')
ON CONFLICT (key) DO NOTHING;
