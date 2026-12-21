# PT-08 publishing with rights (part 1, server)

Adds `POST /publications`, `GET /publications`, `GET /publications/{id}`, `POST /publications/{id}/withdraw` and the no-sign-in `GET /publications/{id}/public`, tables `publications`, `publication_items`, `publication_events` (migration 0260), and switches `mvx_publish_v2` (seed 340) and `mvx_member_publish` (seed 341), both off.

Additive only: installed phones and the older web never call these paths. Rolling back means the switches off; no data is lost.

LEGAL GATE: YES. Member publishing needs counsel to record the takedown clocks (CQ-05), the moderation duty staffed (CQ-07), and the rights statement wording confirmed (PROPOSED). Do not switch `mvx_member_publish` on in production before that. Professional portfolio publishing is unchanged.

Part 2 and 3 (same PR): `Publication` gains `item_id` (the published board's id) so the owner's phone finds a board's live page; additive, nothing else reads it. The web page `/p/{id}` (never indexed) and the phone Publish screen (board menu, both switches) read only these paths.
