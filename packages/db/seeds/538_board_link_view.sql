-- Seed 538 (PT-05 FR-6, 30 Dec 2026). Idempotent; runs in every environment. The switch is off.
-- No personal data, no secrets, no rates. ON CONFLICT DO NOTHING.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_board_link_view', '{"enabled":false}',
   'A board shared as a view-only link opens on the web without signing in; needs mvx_board_collab. Off in production until the wording is approved (OD-12)')
ON CONFLICT (key) DO NOTHING;
