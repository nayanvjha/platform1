-- Seed 242 (PT-05, collaborative boards, 19 Dec 2026). Idempotent; runs in every environment. No
-- personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_board_collab: board members with viewer, commenter and editor roles (migration 0220).
-- Stored off until the phone walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_board_collab', '{"enabled":false}',
   'PT-05: invite family and a chosen professional to a board; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
