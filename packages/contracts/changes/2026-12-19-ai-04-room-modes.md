## 19 December 2026, AI-04 part 1 furnish or redesign job cards, phone (version bump at merge)

- Additive. New feature switch `mvx_ai_modes` (area Room photo and Tatva AI, requires `mvx_ai_designer_entry`, stored off, seed 237). No API, schema or response change: the job cards write existing `WorkspaceSettings` keys (`furnishing`, `plants`, `accessories`, `room_state`, `photo_flow`, `photo_tool`, `preservation`) through the existing `PATCH` and generate routes; the photo tools keys stay behind `ahs_photo_tools` on the server as before.
- Legal gate: none.
