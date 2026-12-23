-- Seed 475 (INT-05, comparing quotes, 23 Dec 2026). Idempotent; runs in every environment. No personal data, no secrets.
-- ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_quote_compare: a homeowner sets up to three quotes of one project side by side. Needs quotation_studio. Stored off. No legal gate.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_quote_compare', '{"enabled":false}',
   'INT-05: compare up to three quotes of one project; needs quotation_studio; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
