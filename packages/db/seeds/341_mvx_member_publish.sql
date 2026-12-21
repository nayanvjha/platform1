-- Seed 341 (PT-08, members publish boards, 19 Dec 2026). Idempotent; runs in every environment. No
-- personal data, no secrets. ON CONFLICT DO NOTHING.
-- features.mvx_member_publish: a member publishes a board. Off; a legal gate applies: counsel must
-- record the takedown clocks (CQ-05) and the moderation duty must be staffed (CQ-07) first.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_member_publish', '{"enabled":false}',
   'PT-08: members publish boards; off in production until counsel records CQ-05 and CQ-07')
ON CONFLICT (key) DO NOTHING;
