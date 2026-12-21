## 19 December 2026, PT-02 personalised Ideas feed with explained ranking (version bump at merge)

- Additive. `CanvasFeedQuery.personalise` (`0` or `1`, optional), `FeedWhyCode`, `FeedWhy`, `SeeFewerReason`, `SeeFewerBody`, `SeeFewerResult`. New routes, 404 while `mvx_feed_personalise` is off: `GET /canvas/feed/why/{ideaId}`, `POST` and `DELETE /ideas/{id}/see-fewer`. `GET /canvas/feed` keeps its response shape; with the switch on, a signed-in member with picks gets the unfiltered feed in their own order (guests, filtered feeds and members with no picks unchanged). OpenAPI regenerated.
- Legal gate: none. Deterministic rules over explicit picks and explicit See fewer answers only; saves, views and dwell time are never read (OD-07, counsel, stays open).
