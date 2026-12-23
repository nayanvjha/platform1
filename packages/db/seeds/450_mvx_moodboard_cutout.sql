-- Seed 450 (MB-03, cut out a picture on a moodboard, 23 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_moodboard_cutout: stored off. It stays off until D-EC-03 and D-MVX-01 are recorded and a
-- background remover is chosen: the only one built is the test one, which real servers never load.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_moodboard_cutout', '{"enabled":false}',
   'MB-03: cut a picture out of its background on a moodboard; off until D-EC-03 and D-MVX-01')
ON CONFLICT (key) DO NOTHING;
