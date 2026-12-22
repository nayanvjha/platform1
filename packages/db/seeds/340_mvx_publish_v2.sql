-- Seed 340 (PT-08, publishing with rights, 19 Dec 2026). Idempotent; runs in every environment. No
-- personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_publish_v2: the master switch for publications (migration 0260), off.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_publish_v2', '{"enabled":false}',
   'PT-08: publishing with a rights statement and a withdraw, the master switch; off, legal gate (CQ-05, CQ-07) for members')
ON CONFLICT (key) DO NOTHING;
-- PT-08 FR: at most 10 publishes a day per member (bucket L-PUBLISH).
UPDATE settings
   SET value = value || '{"publications_per_day":10}'::jsonb
 WHERE key = 'limits.rate' AND NOT (value ? 'publications_per_day');
