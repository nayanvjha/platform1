-- PT-09 (TATVA-MVP-EXPERIENCE, 23 Dec 2026): a private question on a photo, answered within 72 hours.
-- Off: every question route answers 404 and nothing expires. Rollback: set it back to false.

INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_photo_questions', '{"enabled":false}',
   'PT-09: private questions on a published photo; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
