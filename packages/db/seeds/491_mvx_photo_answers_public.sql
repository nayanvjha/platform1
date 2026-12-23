-- PT-09 (TATVA-MVP-EXPERIENCE, 23 Dec 2026): a published answer that other people can read. Legal gate:
-- counsel CQ-05 and CQ-07; never on in production before counsel signs. Off: the public read answers
-- 404 and "publish" is stored only as the professional's wish. Rollback: set it back to false.

INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_photo_answers_public', '{"enabled":false}',
   'PT-09: published answers under a photo; off, legal gate (CQ-05, CQ-07), never on in production before counsel signs')
ON CONFLICT (key) DO NOTHING;
