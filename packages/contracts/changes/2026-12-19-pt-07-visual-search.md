# PT-07 Find this look (part 1, server; no model, no index)

Adds `POST /ideas/visual-search` (`VisualSearchRequest`, `VisualSearchResult`, `VISUAL_SEARCH_COPY`) and the switch `mvx_visual_search` (seed 375), off. The route's JSON body limit is 1.5 MB (the photo itself at most 1 MiB).

Additive only: installed phones and the older web never call this path. Rolling back means the switch off.

LEGAL AND DECISION GATES: YES. No image model is wired until the founder records D-VD-02 (model and weights licence); no image is indexed until counsel records D-SMC-11 and pgvector is enabled (production unverified). Until then the route answers 503 `SERVICE_UNAVAILABLE` (`index_not_ready`) even with the switch on. Do not switch it on in production before those are recorded. Evidence: `TATVA-MVP-EXPERIENCE/EVIDENCE/PT-07/INVESTIGATION.md`.
