## 22 December 2026, UX-05 homeowner onboarding (version bump at merge)

- Additive. `OnboardingIntent`, `OnboardingRoom`, `OnboardingHomeownerRequest`, `OnboardingHomeownerResult`, `OnboardingHomeownerState`. New routes, 404 while `mvx_onboarding_intent` is off: `GET` and `POST /me/onboarding/homeowner`. New nullable columns `homeowner_profiles.primary_intent` and `onboarding_completed_at` (migration 0350). No existing response changes shape.
- `home_projects.request_brief` gains `city` and `whole_home`, which `ProjectRequestBrief` ignores. `brief` is not touched.
