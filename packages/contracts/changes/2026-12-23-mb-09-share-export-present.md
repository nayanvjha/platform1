# MB-09: share, export and present a moodboard

- `GET /canvas/documents/{id}/share-state` (new): role, links that open now, own photo count.
- `POST /canvas/documents/{id}/shares`: optional `include_photos` (absent means no while
  `mvx_moodboard_share` is on).
- Swatch, image and product elements may carry `suggested: 'tatva_ai'`. It cannot be cleared by an
  edit; nor can `made_with_ai` while the picture stays the same.
- `POST /canvas/documents/{id}/exports` answers 429 after ten in an hour (switch on).
