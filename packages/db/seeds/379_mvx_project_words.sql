-- Seed 379 (UX-07, one project one name, 22 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_project_words: the words Project, Job, Room design and Portfolio work, and
-- GET /resolve/project/{id}. Stored off until the phone walk passes and the founder confirms them.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_project_words', '{"enabled":false}',
   'UX-07: one word for each kind of project, and the link resolver; off until the founder confirms the words')
ON CONFLICT (key) DO NOTHING;
