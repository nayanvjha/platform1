-- PT-09: every working limit of follows and photo questions, in one row. All are proposals waiting
-- for the founder's confirmation (FR-4, FR-6, FR-7, FR-8), not measured figures.

INSERT INTO settings (key, value, description) VALUES
  ('community.limits',
   '{"follows_max":200,"questions_per_day":3,"question_min_chars":5,"question_max_chars":280,"answer_max_chars":1000,"answer_hours":72,"rate_window_days":90,"rate_min_questions":5,"rate_min_percent":50}',
   'PT-09 [PROPOSED]: follow limit, daily questions, lengths, answer time and the answer-rate rule for the Ask control')
ON CONFLICT (key) DO NOTHING;
