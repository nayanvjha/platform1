## 23 December 2026, AI-06 surfaces and light on a finished picture (version bump at merge)

- Additive. New `workspace-surfaces.ts` and route `POST /workspace/projects/{id}/surface-edits` (`SurfaceEditsRequest`, 202 `SurfaceEditsResponse` `{edit_id, run_id, uses}`): one to three changes as one run and one new picture. `confirmed_uses` must equal the number of changes, so nothing is used that the cost line did not name.
- Additive. `WorkspaceEdit.surfaces` (`WorkspaceEditSurfaces`), sent only to a client that lists `ai_surfaces` in `x-tatva-client-features`: installed apps parse an edit strictly.
- Additive. `StartSegmentsRequest.surfaces` also asks for walls, floor, ceiling and cabinet fronts.
- `runUses(capability, params)`: how many uses a run counts. The API check, the worker and the reaper read this one function.
- New setting `ai.surface.max_delta_e` (`SurfaceMaxDeltaESetting`), unseeded; absent means 12, an estimate. The measured distance is staff only (`withoutQuality` strips it).
