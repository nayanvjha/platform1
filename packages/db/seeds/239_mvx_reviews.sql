-- Seed 239 (HZ-05, reviews tied to a real job, 19 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_reviews: write, read, reply, dispute and staff decisions on job reviews.
-- Stored off. A legal gate: the review wording and the dispute policy wait for counsel, so production
-- stays off for customers until counsel signs off.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_reviews', '{"enabled":false}',
   'HZ-05: reviews from a real job; legal gate (counsel wording), off for customers in production')
ON CONFLICT (key) DO NOTHING;
