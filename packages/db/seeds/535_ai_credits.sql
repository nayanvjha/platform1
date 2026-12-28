-- Seed 535 (Tatva AI credits and model results). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING.
-- Both are empty: no credit is open, nobody is a tester and no model is preferred. The founder decides
-- each credit; a model is added only with the result of a test.
INSERT INTO settings (key, value, description) VALUES
  ('ai.credits', '{"testers":[],"accounts":{}}',
   'What may be spent on each AI provider account: one sum in paise between two dates, for testers or everyone. Never renewed by itself'),
  ('ai.models', '{"marks":{},"results":[]}',
   'How each AI model did in our own tests and what it cost. The cheapest one that reaches the mark of a task is used')
ON CONFLICT (key) DO NOTHING;
