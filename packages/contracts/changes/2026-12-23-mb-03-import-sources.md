## 23 Dec 2026: where a moodboard item came from (MB-03)

- Additive. `CanvasSourceRef` gains `title` and the kind `catalogue_finish`; `source` is also allowed on product, swatch and sticky props. Props are read as a loose record by installed apps, so nothing breaks.
- Additive, by client feature. `CanvasElementNotice.reason` gains `source_removed`, sent only to a client that names `source_removed` in `x-tatva-client-features`. Others get the old list.
- Additive. `GET /canvas/documents/{id}/import-candidates/{source}/{itemId}/thumb` (302). Behind `mvx_moodboard_imports`.
- Additive. `GET /canvas/documents/{id}/import-candidates` takes `q` (up to 80 characters) on the `boards` and `catalogue` tabs.
- Additive. Cut out: `CanvasCutoutBody`, `CanvasCutoutStarted`, `CanvasCutoutCheck`, `CanvasCutoutState`; `GET` and `POST /canvas/documents/{id}/cutout`, `GET /canvas/cutouts/{jobId}`, `POST /canvas/cutouts/{jobId}/cancel`. Switch `mvx_moodboard_cutout` (seed 450, off). Migration 0360 adds `canvas_cutout_jobs`. No background remover is loaded on a real server; choosing one waits on D-EC-03 and D-MVX-01.
