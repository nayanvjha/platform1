## 27 Dec 2026, INT-02: where a chosen Tatva AI picture was made

- Additive: a selection of `GET /home-projects/{id}/ai-selections` may carry `source` (`design`, `room` or `idea`, with its id). Only for the member who made the picture, and only for a client that lists `selection_source` in `x-tatva-client-features`, so installed apps read the same answer as before.
- `shopChoice()` builds the body that records a product picked from Shop the look (`role: 'product'`). The route already took it.
