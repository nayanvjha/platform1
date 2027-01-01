## 27 Dec 2026: Continue with Google on the web

- Additive: `GET /auth/google/status`, `GET /auth/google/start` and `GET /auth/google/callback`
  (`google_sign_in`, off everywhere). The last two are browser page loads that answer 302.
- Changed: `Me.phone_last2` is null for a member who signed up with Google and has no phone number.
  Only the website can sign such a member in, so an installed phone app never receives it.
