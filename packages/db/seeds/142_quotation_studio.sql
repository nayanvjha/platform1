-- Seed 142 (Decorics parity run DQ-2, quotation studio, 13 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a
-- staff change.
-- * features.quotation_studio: stored off. With it off, every quotation studio route (rate library,
--   business details, priced estimate lines, fee alternatives, share links) answers 404 and the
--   project estimate behaves exactly as before.
INSERT INTO settings (key, value, description) VALUES
  ('features.quotation_studio', '{"enabled":false}',
   'DQ: professional quotation studio (rate library, pricing methods, discounts, per-line GST, fee alternatives, share links); off until the founder switches it on')
ON CONFLICT (key) DO NOTHING;
