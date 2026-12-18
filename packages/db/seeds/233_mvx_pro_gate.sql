-- Seed 233 (HZ-02 part 3, the directory gate, 19 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_pro_gate: the directory, search, the rail and a profile's public page list only
-- professionals who are verified AND meet the published profile minimum (contracts
-- profileMinimum). Stored off: before it is switched on in production, the count of listed
-- profiles it would hide goes to the founder (HZ-02 section 12), never a silent hide.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_pro_gate', '{"enabled":false}',
   'HZ-02: list only verified professionals with a complete profile; off until the hidden count is reported')
ON CONFLICT (key) DO NOTHING;
