-- Seed 533 (27 Dec 2026). Idempotent; runs in every environment. The switch is off.
-- No personal data and no secrets: Google's client id and secret are server variables.
INSERT INTO settings (key, value, description) VALUES
  ('features.google_signin', '{"enabled":false}',
   'Continue with Google on the web sign-in page; needs web_member_signin and the two GOOGLE_SIGNIN variables')
ON CONFLICT (key) DO NOTHING;
