-- Seed 320 (MB-06, real products inside a moodboard, 19 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a change.
-- features.mvx_moodboard_products: GET /canvas/documents/{id}/products and the size variant change.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_moodboard_products', '{"enabled":false}',
   'MB-06: the real products on a moodboard with honest size labels and no price; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
