## 28 Dec 2026: a member who signs in with Google deletes their account on the website

- Changed: `POST /me/deletion-request` also takes `{"confirmed_with":"google"}` in place of
  `otp_code`. It is accepted once, within ten minutes of the session's own return from Google;
  otherwise 403 `STEP_UP_REQUIRED`. The phone app's body is unchanged.
- Changed: `GET /me/deletion-preview` and `POST /me/deletion-request` accept the web session.
