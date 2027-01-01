## 29 December 2026, the onboarding answers on the project (UX-05 AC-5)

- Additive. `HomeProjectDetail` may carry `onboarding_answers` (`city`, `pincode`, `room`, `budget_band`). `GET /home-projects/:id` sends it to the owner and editors only, and only to a client that lists `onboarding_answers` in `x-tatva-client-features`.
- `OnboardingAnswers` is the named shape `OnboardingHomeownerState.answers` already had.
