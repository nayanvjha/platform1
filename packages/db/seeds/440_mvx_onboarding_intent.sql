-- Seed 440 (UX-05, homeowner onboarding with intent and first project, 22 Dec 2026). Idempotent;
-- runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never
-- undoes a staff change. features.mvx_onboarding_intent: the intent step after sign-up and
-- GET/POST /me/onboarding/homeowner. Stored off until the phone walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_onboarding_intent', '{"enabled":false}',
   'UX-05: ask a new homeowner what they want to do and start their first project; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
