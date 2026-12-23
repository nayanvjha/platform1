-- PT-09 (TATVA-MVP-EXPERIENCE, 23 Dec 2026): Homes, follow, Following. Off: every follow and homes
-- route answers 404 and Ideas has no follow signal. Rollback: set it back to false.

INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_community_follows', '{"enabled":false}',
   'PT-09: Homes, follow a professional, Following; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
