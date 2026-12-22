-- Seed 378 (PT-10 part 2, rights notices, 21 Dec 2026). Idempotent; runs in every environment. No
-- personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_rights_notice: the public /rights/notice form and the publisher's counter-notice.
-- LEGAL GATE: the form wording, clock lengths and counter-notice process wait for counsel (CQ-05,
-- CQ-07). Never on in production before counsel signs. Off everywhere.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_rights_notice', '{"enabled":false}',
   'PT-10: public rights notice form and counter-notice; counsel gate CQ-05 and CQ-07, never on in production before counsel signs')
ON CONFLICT (key) DO NOTHING;
