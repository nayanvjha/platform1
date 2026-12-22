## 19 December 2026, AI-01 guided room designer entry, phone (version bump at merge)

- Additive. New feature switch `mvx_ai_designer_entry` (area Room photo and Tatva AI, requires `ai_workspace`, stored off, seed 236). No API, schema or response change: the phone opens "Redesign my room" (five steps: photo, room, job, look, go) over the existing `POST /ai/room-photos`, `POST /workspace/projects`, `PATCH /workspace/projects/:id` and `POST /workspace/projects/:id/generations`. Installed apps and the older web ignore the new id.
- Legal gate: none. The Tatva AI consent sheet, its wording and its version are unchanged; generation limits and the per-picture ceiling stay server-side under `ai_workspace`.
