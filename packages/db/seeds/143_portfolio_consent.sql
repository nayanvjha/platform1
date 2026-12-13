-- Seed 142 (P2.6 design parity, screens 092 and 093, 13 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a
-- staff change.
-- * features.portfolio_consent: stored off. A professional asking a homeowner to show their project
--   in a portfolio shows new consent words ("I agree that ... may show these photos and words in
--   their Tatva portfolio") that counsel has not read. The registry keeps the stored switch in local
--   and staging too (testingDefault false), so this row keeps it off everywhere until the founder
--   signs off.
INSERT INTO settings (key, value, description) VALUES
  ('features.portfolio_consent', '{"enabled":false}',
   'P2.6: a professional asks a homeowner to show a project in their portfolio; off until counsel reads the consent words')
ON CONFLICT (key) DO NOTHING;
