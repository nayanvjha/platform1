-- Seed 375 (PT-07, "Find this look" visual search, 19 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a
-- staff change.
-- features.mvx_visual_search: off. GATES: D-VD-02 (model and weights licence), D-SMC-11 (counsel,
-- Tatva AI reading portfolio or library photos), pgvector not enabled. Never on in production
-- before those are recorded.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_visual_search', '{"enabled":false}',
   'PT-07: Find this look (search by photo); off, gated on D-VD-02 and D-SMC-11')
ON CONFLICT (key) DO NOTHING;
-- PT-07 FR-7: 6 visual searches a minute and 40 a day per member (buckets L-VISUAL, L-VISUAL-DAY).
UPDATE settings
   SET value = value || '{"visual_searches_per_minute":6,"visual_searches_per_day":40}'::jsonb
 WHERE key = 'limits.rate' AND NOT (value ? 'visual_searches_per_minute');
