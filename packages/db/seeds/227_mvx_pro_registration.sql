-- Seed 227 (HZ-01, professional registration v2, 18 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- * The India trade list (HZ-01 FR-1): seed 003 already holds 10 of the 14 trades (architects,
--   interior-designers, modular, false-ceiling, carpenters, electricians, plumbers, painters,
--   flooring, civil-site and contractors). The four missing ones are added here as DRAFT, so the
--   public trade list in production does not change on merge. Staff (or the staging profile that
--   turns registration v2 on) set them active; a reseed never flips them back.
-- * features.mvx_pro_registration_v2 and features.mvx_pro_registration_web: stored off; the new
--   steps and the web route stay hidden until the phone walk passes.
INSERT INTO categories (slug, name, sort_order, status, requires_registration, target_count, published_at) VALUES
  ('full-home-interiors', 'Full-Home Interiors', 17, 'draft', NULL, 300, NULL),
  ('waterproofing', 'Waterproofing', 18, 'draft', NULL, 150, NULL),
  ('landscape', 'Landscape', 19, 'draft', NULL, 100, NULL),
  ('vastu-consultants', 'Vastu Consultant', 20, 'draft', NULL, 100, NULL)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_pro_registration_v2', '{"enabled":false}',
   'HZ-01: registration v2 steps (budget bands, languages, styles, pincodes, travel limit); off until the phone walk'),
  ('features.mvx_pro_registration_web', '{"enabled":false}',
   'HZ-01: professional registration on the web; off until the walk passes')
ON CONFLICT (key) DO NOTHING;
