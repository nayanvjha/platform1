-- Seed 539 (AI-02, 30 Dec 2026). Idempotent; runs in every environment. The switch is off.
-- No personal data, no secrets, no rates. ON CONFLICT DO NOTHING.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_ai_gate_blocking', '{"enabled":false}',
   'A design made from a photo that changed the room is not shown, only while ai.checks.preservation.mode is block. Off until D-AIB-08 is recorded; the thresholds are placeholders')
ON CONFLICT (key) DO NOTHING;
