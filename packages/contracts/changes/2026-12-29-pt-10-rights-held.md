## 29 December 2026, PT-10: a rights case says that its content is hidden (version bump at merge)

- Additive, behind `mvx_rights_notice`. `GET /me/rights-cases` may carry `held` on a case, only for a
  client that lists `rights_held` in `x-tatva-client-features`. Installed builds never see it.
