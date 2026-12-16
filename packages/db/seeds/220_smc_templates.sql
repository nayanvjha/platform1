-- Seed 220 (SMC-02, board templates and page sizes, 17 Dec 2026).
-- Idempotent; runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a
-- reseed never undoes a staff change.
-- * features.smc_templates: stored off. Off: the template and fill routes answer 404 and a canvas keeps
--   no page size or slot. On only after a first set is published and the founder's walk (doc 21 R3).
-- * canvas.template_author: the one account whose canvases staff may turn into templates; null until
--   staff name it, so no import works by default.
INSERT INTO settings (key, value, description) VALUES
  ('features.smc_templates', '{"enabled":false}',
   'SMC-02: board templates, page sizes and fill from a board; off until the founder''s walk'),
  ('canvas.template_author', '{"user_id":null}',
   'SMC-02: the member account whose canvases staff may copy into templates; null refuses every import')
ON CONFLICT (key) DO NOTHING;
