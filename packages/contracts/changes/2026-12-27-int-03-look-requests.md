## 27 Dec 2026: INT-03 FR-8, "Tell us what you need"

- Additive: `POST /discovery/look-requests` (`LookRequestCreate`, `LookRequestCreated`), behind
  `mvx_look_search`, for a homeowner when nobody fits a look. Staff side: `GET /admin/look-requests`
  and `PATCH /admin/look-requests/{id}`. New words in `LOOK_REQUEST_COPY`. No existing answer changes.
