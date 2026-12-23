-- Seed 380 (PT-10 part 3, moderation appeals, 22 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_moderation_appeals: a member's list of decisions, one appeal each, the staff appeal
-- and moderation queues, and fingerprints kept after a hide on a report.
-- LEGAL GATE: the appeal wording, process and clocks wait for counsel (CQ-05, CQ-07). Never on in
-- production before counsel signs. Off everywhere.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_moderation_appeals', '{"enabled":false}',
   'PT-10: moderation appeals and the one staff queue; counsel gate CQ-05 and CQ-07, never on in production before counsel signs')
ON CONFLICT (key) DO NOTHING;
