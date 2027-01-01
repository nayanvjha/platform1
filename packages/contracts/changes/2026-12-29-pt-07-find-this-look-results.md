# PT-07 part 3: visual search results are library designs (29 Dec 2026)

`POST /ideas/visual-search` now answers licensed content library designs (`VisualSearchHit`:
`rank`, `design` as `LibraryDesign`, `colours`, `materials`) instead of portfolio image ids, takes an
optional `room`, and `GET /ideas/visual-search` says whether this person may use it. Both are
web-session routes. No installed client reads this path, so the shape change breaks nothing. The
switch `mvx_visual_search` stays off.

The crop box arithmetic (`dragRect`, `CROP_START`, `CROP_STEP`, `CROP_MIN_SIDE`) is exported here
so the phone and the website share it.
