-- INT-08 (TATVA-MVP-EXPERIENCE, 23 Dec 2026): quiet hours for job pushes and three job notices.
-- Off: notices behave as before. Rollback: set it back to false.

INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_journey_notices', '{"enabled":false}',
   'INT-08: quiet hours for job pushes, estimate opened, milestone due; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
