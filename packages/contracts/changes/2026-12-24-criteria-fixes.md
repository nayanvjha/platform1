## 24 Dec 2026, checks found by the acceptance audit

- `COA_NUMBER_RE` also accepts a two-digit year (`CA/92/14865`), as older certificates print it. `POST` and `PATCH /professionals/me` now refuse (400) a COA number or GSTIN that does not match `COA_NUMBER_RE` or `GSTIN_RE`; before, any text was taken as a COA number.
- `GET /rooms/shared/{token}` answers 410 `LINK_EXPIRED` for a real link that ended or was stopped. A wrong link is still 404. Only the web reads this route.
- Directory and shortlist cards: `rating_avg` is null below 3 reviews; `review_count` is unchanged.
- `GET /home-projects/{id}/assets?kind=redesign_version&made_with_ai=true` leaves out a picture whose choice was taken back.
