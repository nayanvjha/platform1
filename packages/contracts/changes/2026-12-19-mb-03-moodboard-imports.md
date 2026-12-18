## 19 December 2026, MB-03 moodboard Add sheet on the phone (version bump at merge)

- Additive. Switch `mvx_moodboard_imports` (seed 274, off; requires `canvas_phone`). Phone only, over the existing `GET /canvas/documents/{id}/import-candidates` and `POST /canvas/documents/{id}/import`; no route or schema change. Cut out (background removal, `POST /canvas/documents/{id}/cutout`) is not built: it needs a paid model call, a founder spend gate. No legal gate.
