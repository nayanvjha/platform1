-- Seed 401 (HZ-03, which claims are required, 23 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- D-MVX-04 is not decided: this is the proposal (a COA number for trades that need a registration,
-- nothing else). It only labels claims as required while `features.mvx_pro_claims` is on.
INSERT INTO settings (key, value, description) VALUES
  ('verification.mandatory_claims', '{"registration_trades":["coa"],"all_trades":[]}',
   'HZ-03: claims shown as required, for registration trades and for every trade (D-MVX-04 proposal)')
ON CONFLICT (key) DO NOTHING;
