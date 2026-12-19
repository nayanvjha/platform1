## 19 December 2026, PS-04 export geometry hash, server (version bump at merge)

- Additive. New feature switch `mvx_plan_export_hash` (area House plans, requires `plan_generation`, stored off, seed 330). With it on, `GET /plans/{id}/exports/glb` writes the version's geometry hash and rules version into the GLB `asset.extras` and answers it in the `X-Tatva-Geometry-Hash` header (hash of the whole version, also for the phone profile). Nothing changes in the geometry. No legal gate applies: the hash is a fingerprint of the plan's own geometry and reveals no content.
