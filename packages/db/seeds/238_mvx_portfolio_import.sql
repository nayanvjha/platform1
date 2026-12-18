-- Seed 238 (HZ-04, portfolio import from a Tatva job, 19 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_portfolio_import: importable jobs, import, job facts and the public "Done on Tatva" proof.
-- Stored off until the phone walk passes. No legal gate of its own; publishing an imported project still
-- needs the homeowner's consent (features.portfolio_consent, legal gate: counsel wording, stays off).
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_portfolio_import', '{"enabled":false}',
   'HZ-04: import a finished job into the portfolio, job facts, Done on Tatva; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
