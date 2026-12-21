## 19 December 2026, AI-08 server: the plan before a refinement runs, and Branch under its own name (version bump at merge)

- Additive, no new switch, no migration. `POST /workspace/projects/{id}/turns/preview` (body `{ text, version_id }`, answer `TurnPlanPreview`: `kind` plan, ask, needs_version or refused; `keeps`, `changes`, `makes_picture`, `uses` 0 or 1). It calls no model, writes no turn, queues nothing and uses nothing up: the plan is worked out in code from the member's words, the conversation's keep list and a closed list of change areas. 404 while `ai_workspace_chat` is off and on a server older than this route (a client that gets 404 skips the preview and sends the turn as before).
- `POST /rooms/versions/{versionId}/branch` (201 `{ version_id }`): the same as `duplicate` with `same_project: true`, under the name the results screen uses. The version it branches from is never changed.
- Legal gate: none.
