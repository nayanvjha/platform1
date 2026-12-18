-- Seed 233 (PT-03, source labels on ideas, 19 Dec 2026). Idempotent; runs in every environment. No
-- personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_idea_source_labels: ideas carry `source` and `place`, related ideas `relaxed`, for a
-- client that lists idea_source. Stored off until the phone walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_idea_source_labels', '{"enabled":false}',
   'PT-03: where an idea''s picture came from, on tiles and detail; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
